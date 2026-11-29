import { spawn } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  buildRoboRioCandidates,
  classifyRoboRioMode,
  type BridgeHealth,
  type BridgeSyncFile,
  type GradleTask,
  type NetworkAdapterInfo,
  type RoboRioProbeEntry,
  type RoboRioStatus,
} from "./client";

export const ROBORIO_PROBE_PORTS = [22, 80, 5810] as const;

export interface LocalGradleJob {
  id: string;
  task: GradleTask;
  lines: string[];
  done: boolean;
  exitCode: number;
}

interface LocalBridgeState {
  activeJobId: string | null;
  lastSyncedFolder: string | null;
  jobs: Map<string, LocalGradleJob>;
}

const globalForBridge = globalThis as typeof globalThis & {
  __firstStudioLocalBridge?: LocalBridgeState;
};

function getBridgeState(): LocalBridgeState {
  if (!globalForBridge.__firstStudioLocalBridge) {
    globalForBridge.__firstStudioLocalBridge = {
      activeJobId: null,
      lastSyncedFolder: null,
      jobs: new Map<string, LocalGradleJob>(),
    };
  }
  return globalForBridge.__firstStudioLocalBridge;
}

function extractHostname(hostHeader: string | null): string {
  if (!hostHeader) return "";
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const endIdx = trimmed.indexOf("]");
    return endIdx !== -1 ? trimmed.slice(0, endIdx + 1) : trimmed;
  }
  const colonIdx = trimmed.indexOf(":");
  return colonIdx !== -1 ? trimmed.slice(0, colonIdx) : trimmed;
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

export function isLocalBridgeAllowed(reqHeaders: Headers): boolean {
  if (process.env.VERCEL || process.env.CF_PAGES || process.env.NETLIFY) {
    return false;
  }
  const host = extractHostname(reqHeaders.get("host"));
  if (!isLoopbackHost(host)) {
    return false;
  }
  const origin = reqHeaders.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).hostname.toLowerCase();
      if (!isLoopbackHost(originHost)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function listLocalNetworkAdapters(): NetworkAdapterInfo[] {
  const ifaces = os.networkInterfaces();
  const adapters: NetworkAdapterInfo[] = [];
  const virtualPattern = /vethernet|wsl|hyper-v|loopback|docker|vmware|virtualbox|tailscale|zerotier/i;

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries || virtualPattern.test(name)) continue;
    for (const entry of entries) {
      if (entry.internal || entry.family !== "IPv4") continue;
      const address = entry.address;
      let kind: NetworkAdapterInfo["kind"] = "other";
      if (address.startsWith("172.22.11.")) {
        kind = "usb";
      } else if (/wi-?fi|wireless|wlan|802\.11/i.test(name)) {
        kind = "wifi";
      } else if (/ethernet|eth|en\d|lan|realtek|intel|usb.*lan|killer/i.test(name)) {
        kind = "ethernet";
      }
      adapters.push({
        name,
        address,
        kind,
        linkLocal: address.startsWith("169.254."),
      });
    }
  }

  const order: Record<NetworkAdapterInfo["kind"], number> = {
    ethernet: 0,
    usb: 1,
    wifi: 2,
    other: 3,
  };
  return adapters.sort((a, b) => order[a.kind] - order[b.kind]);
}

function connectTcpPort(ip: string, port: number, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (result: number | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(port));
    socket.once("timeout", () => finish(null));
    socket.once("error", () => finish(null));
    socket.connect(port, ip);
  });
}

async function resolveIpv4WithTimeout(host: string, timeoutMs: number): Promise<string | null> {
  if (net.isIP(host) === 4) {
    return host;
  }
  let timer: NodeJS.Timeout | undefined;
  try {
    const res = await Promise.race([
      dns.lookup(host, { family: 4 }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return res && "address" in res ? res.address : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function probeTcpHost(
  host: string,
  ports: readonly number[] = ROBORIO_PROBE_PORTS,
  timeoutMs = 550,
): Promise<{ resolvedIp: string; port: number } | null> {
  const resolvedIp = await resolveIpv4WithTimeout(host, timeoutMs + 100);
  if (!resolvedIp) return null;

  const portResults = await Promise.all(
    ports.map((port) => connectTcpPort(resolvedIp, port, timeoutMs)),
  );
  const openPort = portResults.find((p): p is number => p !== null);
  return openPort !== undefined ? { resolvedIp, port: openPort } : null;
}

export async function probeRoboRioLocal(
  teamNumber: number,
  customHost?: string | null,
): Promise<RoboRioStatus> {
  const candidates = buildRoboRioCandidates(teamNumber, customHost);
  const probes = await Promise.all(
    candidates.map(async (c) => ({
      candidate: c,
      hit: await probeTcpHost(c.host, ROBORIO_PROBE_PORTS, 550),
    })),
  );

  const probeResults: RoboRioProbeEntry[] = probes.map((p) => ({
    host: p.candidate.host,
    mode: classifyRoboRioMode(p.candidate.host, p.hit?.resolvedIp ?? null),
    reachable: p.hit !== null,
    resolvedIp: p.hit?.resolvedIp ?? null,
    port: p.hit?.port ?? null,
  }));

  const winner = probes.find((p) => p.hit !== null);
  const adapters = listLocalNetworkAdapters();

  if (winner && winner.hit) {
    return {
      reachable: true,
      address: winner.candidate.host,
      resolvedIp: winner.hit.resolvedIp,
      port: winner.hit.port,
      mode: classifyRoboRioMode(winner.candidate.host, winner.hit.resolvedIp),
      checked: candidates.map((c) => c.host),
      probeResults,
      adapters,
    };
  }

  return {
    reachable: false,
    address: null,
    resolvedIp: null,
    port: null,
    mode: "none",
    checked: candidates.map((c) => c.host),
    probeResults,
    adapters,
  };
}

function getWorkspaceRoot(): string {
  return path.resolve(os.homedir(), "FIRSTStudio");
}

function resolveTargetFolder(projectName: string): string {
  const safe = projectName.replace(/[^A-Za-z0-9_-]/g, "-") || "robot";
  return path.resolve(getWorkspaceRoot(), safe);
}

async function resolveWpilibJdkHome(): Promise<string | null> {
  const candidates = [
    path.join(os.homedir(), "wpilib", "2026", "jdk"),
    process.env.PUBLIC ? path.join(process.env.PUBLIC, "wpilib", "2026", "jdk") : "",
    "C:\\Users\\Public\\wpilib\\2026\\jdk",
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      const stat = await fs.stat(dir);
      if (stat.isDirectory()) return dir;
    } catch {
      // Try next JDK path
    }
  }
  return process.env.JAVA_HOME || null;
}

export async function getLocalBridgeHealth(): Promise<BridgeHealth> {
  const state = getBridgeState();
  const jdkHome = await resolveWpilibJdkHome();
  return {
    ok: true,
    version: "0.2.0-local",
    folder: state.lastSyncedFolder ?? getWorkspaceRoot(),
    configuredFolder: null,
    jdkVersion: jdkHome ?? process.version,
    activeJob: state.activeJobId,
    builtin: true,
  };
}

export async function syncLocalProjectFiles(
  projectName: string,
  files: BridgeSyncFile[],
): Promise<{ ok: boolean; written: number; folder: string }> {
  const targetDir = resolveTargetFolder(projectName);
  await fs.mkdir(targetDir, { recursive: true });

  let written = 0;
  for (const entry of files) {
    if (!entry || typeof entry.path !== "string" || typeof entry.content !== "string") continue;
    if (path.isAbsolute(entry.path)) {
      throw new Error("Absolute path not allowed");
    }
    const dest = path.resolve(targetDir, entry.path);
    if (!dest.startsWith(targetDir + path.sep)) {
      throw new Error("Path traversal rejected");
    }
    await fs.mkdir(path.dirname(dest), { recursive: true });
    if (entry.encoding === "base64") {
      await fs.writeFile(dest, Buffer.from(entry.content, "base64"));
    } else {
      await fs.writeFile(dest, entry.content, "utf8");
    }
    written++;
  }

  getBridgeState().lastSyncedFolder = targetDir;
  return { ok: true, written, folder: targetDir };
}

export async function startLocalGradleJob(
  task: GradleTask,
  projectName: string,
): Promise<string> {
  const state = getBridgeState();
  const projectDir = resolveTargetFolder(projectName);
  try {
    await fs.access(path.join(projectDir, "build.gradle"));
  } catch {
    throw new Error("Project folder missing build.gradle; sync first");
  }

  const isWindows = process.platform === "win32";
  const wrapper = path.join(projectDir, isWindows ? "gradlew.bat" : "gradlew");
  try {
    await fs.access(wrapper);
  } catch {
    throw new Error(`gradlew not found in ${projectDir}`);
  }
  if (!isWindows) {
    await fs.chmod(wrapper, 0o755);
  }

  const jobId = crypto.randomUUID();
  const job: LocalGradleJob = {
    id: jobId,
    task,
    lines: [],
    done: false,
    exitCode: -1,
  };
  state.jobs.set(jobId, job);
  state.activeJobId = jobId;

  const jdkHome = await resolveWpilibJdkHome();
  const env = { ...process.env };
  if (jdkHome) {
    env.JAVA_HOME = jdkHome;
  }

  const cmd = isWindows ? "cmd.exe" : wrapper;
  const args = isWindows ? ["/d", "/s", "/c", wrapper, task, "--no-daemon"] : [task, "--no-daemon"];
  job.lines.push(`> ${cmd} ${args.join(" ")}`);

  const child = spawn(cmd, args, { cwd: projectDir, env });
  const pushChunk = (chunk: Buffer, remainder: { value: string }) => {
    const text = remainder.value + chunk.toString("utf8");
    const split = text.split(/\r?\n/);
    remainder.value = split.pop() ?? "";
    for (const line of split) {
      job.lines.push(line);
    }
  };
  const outRem = { value: "" };
  const errRem = { value: "" };

  child.stdout?.on("data", (d: Buffer) => pushChunk(d, outRem));
  child.stderr?.on("data", (d: Buffer) => pushChunk(d, errRem));
  child.on("error", (err) => {
    job.lines.push(`ERROR: ${err.message}`);
    job.exitCode = 1;
    job.done = true;
    if (state.activeJobId === jobId) state.activeJobId = null;
  });
  child.on("close", (code) => {
    if (outRem.value) job.lines.push(outRem.value);
    if (errRem.value) job.lines.push(errRem.value);
    job.exitCode = code ?? 1;
    job.done = true;
    if (state.activeJobId === jobId) state.activeJobId = null;
  });

  return jobId;
}

export function getLocalGradleJob(jobId: string): LocalGradleJob | undefined {
  return getBridgeState().jobs.get(jobId);
}
