export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:47321";
export const BUILTIN_BRIDGE_URL = "/api/bridge";
export const BUILTIN_BRIDGE_TOKEN = "local-builtin";

export type GradleTask = "build" | "deploy" | "simulateJava";
export type RoboRioMode = "usb" | "ethernet" | "mdns" | "none";

export interface NetworkAdapterInfo {
  name: string;
  address: string;
  kind: "ethernet" | "usb" | "wifi" | "other";
  linkLocal: boolean;
}

export interface BridgeHealth {
  ok: boolean;
  version: string;
  folder: string | null;
  configuredFolder?: string | null;
  jdkVersion: string;
  activeJob: string | null;
  builtin?: boolean;
}

export interface RoboRioProbeEntry {
  host: string;
  mode: Exclude<RoboRioMode, "none">;
  reachable: boolean;
  resolvedIp: string | null;
  port: number | null;
}

export interface RoboRioStatus {
  reachable: boolean;
  address: string | null;
  resolvedIp?: string | null;
  port?: number | null;
  mode: RoboRioMode;
  checked: string[];
  probeResults?: RoboRioProbeEntry[];
  adapters?: NetworkAdapterInfo[];
}

export function getRoboRioProbeHint(entry: RoboRioProbeEntry): string {
  const lower = entry.host.toLowerCase();
  if (entry.reachable) {
    return entry.resolvedIp && entry.resolvedIp !== entry.host
      ? `conectado (${entry.resolvedIp}${entry.port ? `:${entry.port}` : ""})`
      : `conectado${entry.port ? ` (:${entry.port})` : ""}`;
  }
  if (lower === "172.22.11.2" || lower.startsWith("172.22.11.")) {
    return "use a porta USB Device no roboRIO";
  }
  if (lower.endsWith(".local") || lower.endsWith(".lan")) {
    return "cabo direto usa mDNS; verifique cabo RJ45 e firewall";
  }
  if (/^10\./.test(lower)) {
    return "confira se o PC está em 10.TE.AM.x ou desligue o Wi-Fi";
  }
  return "host inacessível nas portas 22/80/5810";
}

export interface RoboRioCandidate {
  host: string;
  mode: Exclude<RoboRioMode, "none">;
}

export function sanitizeRoboRioHost(raw?: string | null): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\//, "");
  const slashIdx = cleaned.indexOf("/");
  if (slashIdx !== -1) cleaned = cleaned.slice(0, slashIdx);
  const colonIdx = cleaned.indexOf(":");
  if (colonIdx !== -1) cleaned = cleaned.slice(0, colonIdx);
  cleaned = cleaned.replace(/\.+$/, "");
  if (
    !cleaned ||
    cleaned.length > 253 ||
    !/^[a-z0-9.-]+$/.test(cleaned) ||
    cleaned.startsWith(".") ||
    cleaned.startsWith("-") ||
    cleaned.endsWith("-")
  ) {
    return null;
  }
  return cleaned;
}

export function classifyRoboRioMode(
  host: string,
  resolvedIp?: string | null,
): Exclude<RoboRioMode, "none"> {
  const ip = (resolvedIp || "").trim();
  const target = ip || host.trim().toLowerCase();
  if (target === "172.22.11.2" || target.startsWith("172.22.11.")) {
    return "usb";
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(target)) {
    return "ethernet";
  }
  const lowerHost = host.trim().toLowerCase();
  if (lowerHost.endsWith(".local") || lowerHost.endsWith(".lan")) {
    return "mdns";
  }
  return "ethernet";
}

export function buildRoboRioCandidates(
  teamNumber: number,
  customHost?: string | null,
): RoboRioCandidate[] {
  const candidates: RoboRioCandidate[] = [];
  const seen = new Set<string>();
  const add = (host: string, mode: Exclude<RoboRioMode, "none">) => {
    const key = host.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ host, mode });
  };

  const cleanHost = sanitizeRoboRioHost(customHost);
  if (cleanHost) {
    add(cleanHost, classifyRoboRioMode(cleanHost));
  }

  if (Number.isInteger(teamNumber) && teamNumber > 0) {
    const hi = Math.floor(teamNumber / 100);
    const lo = teamNumber % 100;
    if (hi <= 255) {
      add(`10.${hi}.${lo}.2`, "ethernet");
    }
    add(`roborio-${teamNumber}-frc.local`, "mdns");
    add(`roborio-${teamNumber}-frc.lan`, "mdns");
    add(`roborio-${teamNumber}-frc.frc-field.local`, "mdns");
  }

  add("172.22.11.2", "usb");
  return candidates;
}

export interface BridgeSyncFile {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
}

export interface BridgeLogEvent {
  type: "log" | "done";
  line?: string;
  exitCode?: number;
}

export interface ParsedGradleLine {
  line: string;
  isError: boolean;
}

export function parseGradleErrorLine(line: string): ParsedGradleLine {
  const isError =
    /\berror:/i.test(line) ||
    /^FAILURE:/.test(line) ||
    /^ERROR:/.test(line) ||
    /\.java:\d+:/.test(line);
  return { line, isError };
}

function cleanBaseUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

export async function checkBridgeHealth(
  baseUrl = DEFAULT_BRIDGE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<BridgeHealth> {
  const res = await fetchImpl(`${cleanBaseUrl(baseUrl)}/health`);
  if (!res.ok) {
    throw new Error(`Bridge /health failed (${res.status})`);
  }
  return (await res.json()) as BridgeHealth;
}

export async function pairWithBridge(
  code: string,
  baseUrl = DEFAULT_BRIDGE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${cleanBaseUrl(baseUrl)}/pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code.trim().toUpperCase() }),
  });
  if (!res.ok) {
    throw new Error(
      res.status === 401
        ? "Código de pareamento inválido"
        : `Falha ao parear com o Bridge (${res.status})`,
    );
  }
  const data = (await res.json()) as { token: string };
  return data.token;
}

export async function probeRoboRio(
  teamNumber: number,
  token: string,
  baseUrl = DEFAULT_BRIDGE_URL,
  fetchImpl: typeof fetch = fetch,
  customHost?: string | null,
): Promise<RoboRioStatus> {
  const params = new URLSearchParams({ team: String(teamNumber) });
  const cleanHost = sanitizeRoboRioHost(customHost);
  if (cleanHost) {
    params.set("host", cleanHost);
  }
  const res = await fetchImpl(
    `${cleanBaseUrl(baseUrl)}/roborio?${params.toString()}`,
    {
      headers: { "X-Bridge-Token": token },
    },
  );
  if (!res.ok) {
    throw Object.assign(new Error(`Falha ao verificar roboRIO (${res.status})`), {
      status: res.status,
    });
  }
  return (await res.json()) as RoboRioStatus;
}

export async function syncProjectToBridge(
  projectName: string,
  files: BridgeSyncFile[],
  token: string,
  baseUrl = DEFAULT_BRIDGE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; written: number; folder: string }> {
  const res = await fetchImpl(`${cleanBaseUrl(baseUrl)}/sync`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bridge-Token": token,
    },
    body: JSON.stringify({ projectName, files }),
  });
  if (!res.ok) {
    throw new Error(`Falha ao enviar arquivos para o Bridge (${res.status})`);
  }
  return (await res.json()) as { ok: boolean; written: number; folder: string };
}

export async function startGradleJob(
  task: GradleTask,
  projectName: string,
  token: string,
  baseUrl = DEFAULT_BRIDGE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchImpl(`${cleanBaseUrl(baseUrl)}/run`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bridge-Token": token,
    },
    body: JSON.stringify({ task, projectName }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Falha ao iniciar ./gradlew ${task} (${res.status})`);
  }
  const data = (await res.json()) as { jobId: string };
  return data.jobId;
}

export async function streamGradleJob(
  jobId: string,
  token: string,
  onEvent: (event: BridgeLogEvent) => void,
  baseUrl = DEFAULT_BRIDGE_URL,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(
    `${cleanBaseUrl(baseUrl)}/jobs/${encodeURIComponent(jobId)}/stream`,
    {
      headers: { "X-Bridge-Token": token },
    },
  );
  if (!res.ok || !res.body) {
    throw new Error(`Falha ao ler stream do Bridge (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const rawLine of block.split(/\r?\n/)) {
      if (rawLine.startsWith("event:")) {
        eventName = rawLine.slice("event:".length).trim();
      } else if (rawLine.startsWith("data:")) {
        dataLines.push(rawLine.slice("data:".length).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    try {
      const parsed = JSON.parse(rawData) as unknown;
      if (eventName === "log" && typeof parsed === "string") {
        onEvent({ type: "log", line: parsed });
      } else if (
        eventName === "done" &&
        typeof parsed === "object" &&
        parsed !== null &&
        "exitCode" in parsed
      ) {
        onEvent({
          type: "done",
          exitCode: Number((parsed as { exitCode: number }).exitCode),
        });
      }
    } catch {
      onEvent({ type: "log", line: rawData });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (block.trim()) processBlock(block);
      sepIdx = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) {
    processBlock(buffer);
  }
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
