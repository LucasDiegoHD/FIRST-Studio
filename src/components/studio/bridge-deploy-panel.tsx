"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Cable,
  Hammer,
  Link2,
  Play,
  Radio,
  Rocket,
  Terminal,
  Wifi,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  BRIDGE_TOKEN_KEY,
  BRIDGE_URL_KEY,
  ROBORIO_HOST_KEY,
  notifyBridgeUpdated,
  readBridgeStorage,
  writeBridgeStorage,
} from "@/hooks/useBridgeStatus";
import {
  BUILTIN_BRIDGE_TOKEN,
  BUILTIN_BRIDGE_URL,
  DEFAULT_BRIDGE_URL,
  arrayBufferToBase64,
  checkBridgeHealth,
  pairWithBridge,
  parseGradleErrorLine,
  getRoboRioProbeHint,
  probeRoboRio,
  startGradleJob,
  streamGradleJob,
  syncProjectToBridge,
  type BridgeHealth,
  type BridgeSyncFile,
  type GradleTask,
  type RoboRioStatus,
} from "@/lib/bridge/client";
import { generateProjectFiles } from "@/lib/generator";
import { collectSkeletonAssets } from "@/lib/local-folder";
import type { CiprixProject } from "@/lib/schema/ciprix-project";
import { useProject } from "@/context/project-context";

interface BridgeDeployPanelProps {
  project: CiprixProject;
  hasLocalFolder: boolean;
  deploySignal?: number;
  onSyncLocalBeforeRun?: () => Promise<boolean>;
  onChangeTeamNumber?: (teamNumber: number) => void;
}

function formatRoboRioConnectionLabel(status: RoboRioStatus): string {
  if (!status.reachable || !status.address) return "roboRIO offline";
  const ipTag =
    status.resolvedIp && status.resolvedIp !== status.address
      ? ` → ${status.resolvedIp}`
      : "";
  const portTag = status.port ? ` :${status.port}` : "";
  if (status.mode === "usb") {
    return `USB · ${status.address}${portTag}`;
  }
  if (status.resolvedIp?.startsWith("169.254.") || status.address.startsWith("169.254.")) {
    return `Ethernet (Cabo Direto) · ${status.address}${ipTag}${portTag}`;
  }
  return `Ethernet · ${status.address}${ipTag}${portTag}`;
}

export function BridgeDeployPanel({
  project,
  hasLocalFolder,
  deploySignal = 0,
  onSyncLocalBeforeRun,
  onChangeTeamNumber,
}: BridgeDeployPanelProps) {
  const { tr } = useProject();
  const [bridgeUrl, setBridgeUrl] = useState(DEFAULT_BRIDGE_URL);
  const [pairCode, setPairCode] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [usingBuiltin, setUsingBuiltin] = useState(false);
  const [builtinAvailable, setBuiltinAvailable] = useState<boolean | null>(null);
  const [health, setHealth] = useState<BridgeHealth | null>(null);
  const [rioStatus, setRioStatus] = useState<RoboRioStatus | null>(null);
  const [customHost, setCustomHost] = useState("");
  const [teamDraft, setTeamDraft] = useState(
    project.project.teamNumber > 0 ? String(project.project.teamNumber) : "",
  );
  const [connecting, setConnecting] = useState(false);
  const [probing, setProbing] = useState(false);
  const [runningTask, setRunningTask] = useState<GradleTask | null>(null);
  const [lastExitCode, setLastExitCode] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const logContainerRef = useRef<HTMLPreElement | null>(null);
  const stickToBottomRef = useRef(true);
  const lastDeploySignalRef = useRef(0);
  const runTaskRef = useRef<((task: GradleTask) => Promise<void>) | null>(null);

  useEffect(() => {
    setTeamDraft(project.project.teamNumber > 0 ? String(project.project.teamNumber) : "");
  }, [project.project.teamNumber]);

  const runProbe = useCallback(
    async (tok: string, url: string, hostOverride: string, team: number) => {
      setProbing(true);
      try {
        const res = await probeRoboRio(team, tok, url, fetch, hostOverride);
        setRioStatus(res);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : tr("Falha ao verificar roboRIO", "Failed to check roboRIO"));
      } finally {
        setProbing(false);
      }
    },
    [tr],
  );

  useEffect(() => {
    const savedHost = readBridgeStorage(ROBORIO_HOST_KEY) ?? "";
    setCustomHost(savedHost);

    const savedToken = readBridgeStorage(BRIDGE_TOKEN_KEY);
    const savedUrl = readBridgeStorage(BRIDGE_URL_KEY);

    if (savedToken && savedUrl && savedUrl !== BUILTIN_BRIDGE_URL) {
      setBridgeUrl(savedUrl);
      setToken(savedToken);
      setUsingBuiltin(false);
      void checkBridgeHealth(savedUrl)
        .then((h) => setHealth(h))
        .catch(() => {});
      void checkBridgeHealth(BUILTIN_BRIDGE_URL)
        .then((h) => setBuiltinAvailable(Boolean(h.ok && h.builtin)))
        .catch(() => setBuiltinAvailable(false));
      return;
    }

    void checkBridgeHealth(BUILTIN_BRIDGE_URL)
      .then((h) => {
        if (h.ok && h.builtin) {
          setBuiltinAvailable(true);
          setUsingBuiltin(true);
          setBridgeUrl(BUILTIN_BRIDGE_URL);
          setToken(BUILTIN_BRIDGE_TOKEN);
          setHealth(h);
        } else {
          setBuiltinAvailable(false);
        }
      })
      .catch(() => setBuiltinAvailable(false));
  }, []);

  useEffect(() => {
    if (!token) return;
    void runProbe(token, bridgeUrl, customHost, project.project.teamNumber);
  }, [token, bridgeUrl, project.project.teamNumber, customHost, runProbe]);

  useEffect(() => {
    const el = logContainerRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [logs]);

  const handleConnectExternal = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const targetUrl = bridgeUrl === BUILTIN_BRIDGE_URL ? DEFAULT_BRIDGE_URL : bridgeUrl;
      const h = await checkBridgeHealth(targetUrl);
      setHealth(h);
      const tok = await pairWithBridge(pairCode, targetUrl);
      setUsingBuiltin(false);
      setBridgeUrl(targetUrl);
      setToken(tok);
      writeBridgeStorage(BRIDGE_TOKEN_KEY, tok);
      writeBridgeStorage(BRIDGE_URL_KEY, targetUrl);
      notifyBridgeUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tr("Falha ao conectar no Bridge", "Failed to connect to the Bridge"));
    } finally {
      setConnecting(false);
    }
  };

  const handleSwitchMode = async (external: boolean) => {
    setErrorMsg(null);
    if (external) {
      setUsingBuiltin(false);
      setBridgeUrl(DEFAULT_BRIDGE_URL);
      setToken(null);
      setHealth(null);
      setRioStatus(null);
      writeBridgeStorage(BRIDGE_TOKEN_KEY, null);
      writeBridgeStorage(BRIDGE_URL_KEY, DEFAULT_BRIDGE_URL);
      notifyBridgeUpdated();
      return;
    }
    try {
      const h = await checkBridgeHealth(BUILTIN_BRIDGE_URL);
      setHealth(h);
      setUsingBuiltin(true);
      setBridgeUrl(BUILTIN_BRIDGE_URL);
      setToken(BUILTIN_BRIDGE_TOKEN);
      writeBridgeStorage(BRIDGE_TOKEN_KEY, null);
      writeBridgeStorage(BRIDGE_URL_KEY, null);
      notifyBridgeUpdated();
    } catch {
      setErrorMsg(tr("Bridge local embutido indisponível neste servidor.", "Built-in local Bridge is unavailable on this server."));
    }
  };

  const handleSaveCustomHost = (nextValue: string) => {
    setCustomHost(nextValue);
    writeBridgeStorage(ROBORIO_HOST_KEY, nextValue.trim() || null);
    notifyBridgeUpdated();
  };

  const handleSaveTeam = () => {
    const parsed = Number.parseInt(teamDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 99999) {
      setErrorMsg(tr("Informe um número de equipe válido (1 a 99999).", "Enter a valid team number (1 to 99999)."));
      return;
    }
    setErrorMsg(null);
    onChangeTeamNumber?.(parsed);
  };

  const handleProbeRio = async () => {
    if (!token) return;
    setErrorMsg(null);
    await runProbe(token, bridgeUrl, customHost, project.project.teamNumber);
  };

  const handleRunTask = async (task: GradleTask) => {
    if (!token || runningTask) return;
    if (task === "deploy" && project.project.teamNumber <= 0) {
      setErrorMsg(tr("Defina o Número da Equipe (> 0) antes de enviar código via Ethernet/USB.", "Set the Team Number (> 0) before deploying code over Ethernet/USB."));
      return;
    }

    setErrorMsg(null);
    setRunningTask(task);
    setLastExitCode(null);
    stickToBottomRef.current = true;
    setLogs([]);

    try {
      if (hasLocalFolder && onSyncLocalBeforeRun) {
        const ok = await onSyncLocalBeforeRun();
        if (!ok) {
          setRunningTask(null);
          return;
        }
      }

      if (!health?.configuredFolder) {
        const initLogs =
          task === "deploy"
            ? [
                rioStatus?.reachable
                  ? tr(`> Bridge detectou roboRIO em ${rioStatus.address}${
                      rioStatus.resolvedIp ? ` (${rioStatus.resolvedIp})` : ""
                    }${rioStatus.port ? ` :${rioStatus.port}` : ""}`, `> Bridge found roboRIO at ${rioStatus.address}${
                      rioStatus.resolvedIp ? ` (${rioStatus.resolvedIp})` : ""
                    }${rioStatus.port ? ` :${rioStatus.port}` : ""}`)
                  : tr("> Bridge: roboRIO não respondeu ao teste rápido; iniciando gradlew deploy...", "> Bridge: roboRIO did not answer the quick check; starting gradlew deploy..."),
                `Sincronizando arquivos (${project.project.name})...`,
              ]
            : [`Sincronizando arquivos (${project.project.name})...`];
        setLogs(initLogs);
        const skeleton = await collectSkeletonAssets(project, true);
        const generated = generateProjectFiles(project);
        const files: BridgeSyncFile[] = [
          ...generated.map((f) => ({ path: f.path, content: f.content, encoding: "utf8" as const })),
          ...skeleton.textFiles.map((f) => ({ path: f.path, content: f.content, encoding: "utf8" as const })),
          ...skeleton.binaryFiles.map((b) => ({
            path: b.path,
            content: arrayBufferToBase64(b.data),
            encoding: "base64" as const,
          })),
        ];
        const syncRes = await syncProjectToBridge(
          project.project.name,
          files,
          token,
          bridgeUrl,
        );
        setLogs((prev) => [...prev, tr(`Sincronizado (${syncRes.written} arquivos) em ${syncRes.folder}`, `Synced (${syncRes.written} files) to ${syncRes.folder}`)]);
      }

      const jobId = await startGradleJob(task, project.project.name, token, bridgeUrl);
      await streamGradleJob(
        jobId,
        token,
        (ev) => {
          if (ev.type === "log" && ev.line !== undefined) {
            setLogs((prev) => [...prev, ev.line!]);
          } else if (ev.type === "done" && ev.exitCode !== undefined) {
            setLastExitCode(ev.exitCode);
          }
        },
        bridgeUrl,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : tr("Erro ao executar Gradle no Bridge", "Error running Gradle on the Bridge");
      setErrorMsg(msg);
      setLogs((prev) => [...prev, `ERROR: ${msg}`]);
      setLastExitCode(1);
    } finally {
      setRunningTask(null);
    }
  };

  runTaskRef.current = handleRunTask;

  useEffect(() => {
    if (deploySignal > lastDeploySignalRef.current && token && !runningTask) {
      lastDeploySignalRef.current = deploySignal;
      void runTaskRef.current?.("deploy");
    }
  }, [deploySignal, token, runningTask]);

  const team = project.project.teamNumber;
  const teamIp =
    team > 0 && Math.floor(team / 100) <= 255
      ? `10.${Math.floor(team / 100)}.${team % 100}.2`
      : null;
  const ethernetAdapters = (rioStatus?.adapters ?? []).filter(
    (a) => a.kind === "ethernet" || a.kind === "usb",
  );

  return (
    <Card className="p-4 space-y-4 border-line-hover bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <Terminal className="h-4 w-4 text-cyan-300" />
          <h3 className="font-headline text-sm font-semibold text-white">
            {tr("Conexão com Robô (Ethernet / USB → Gradle & roboRIO)", "Robot Connection (Ethernet / USB → Gradle & roboRIO)")}
          </h3>
          <Badge variant={token ? "success" : "outline"}>
            {usingBuiltin ? "Bridge Local Auto" : token ? "Pareado" : "Desconectado"}
          </Badge>
          {health?.folder && (
            <span className="font-mono text-[11px] text-slate-400 truncate max-w-[260px]">
              {health.folder}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {usingBuiltin ? (
            <Button size="sm" variant="outline" onClick={() => void handleSwitchMode(true)}>
              {tr("Usar Bridge Externo", "Use External Bridge")}
            </Button>
          ) : (
            <>
              <Input
                value={bridgeUrl === BUILTIN_BRIDGE_URL ? DEFAULT_BRIDGE_URL : bridgeUrl}
                onChange={(e) => setBridgeUrl(e.target.value)}
                className="h-8 w-44 font-mono text-xs"
                placeholder={DEFAULT_BRIDGE_URL}
              />
              <Input
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value.toUpperCase())}
                className="h-8 w-28 font-mono text-xs uppercase"
                placeholder={tr("Código (6)", "Code (6)")}
                maxLength={6}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={connecting || pairCode.trim().length < 4}
                onClick={() => void handleConnectExternal()}
              >
                <Link2 className="h-3.5 w-3.5" />
                {connecting ? "Conectando..." : tr("Conectar", "Connect")}
              </Button>
              {builtinAvailable && (
                <Button size="sm" variant="ghost" onClick={() => void handleSwitchMode(false)}>
                  {tr("Usar Local", "Use Local")}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {!token && !usingBuiltin && (
        <p className="rounded border border-hairline bg-void px-3 py-2 font-mono text-[11px] text-slate-300">
          {tr("Rode no notebook da Driver Station:", "Run on the Driver Station laptop:")}{" "}
          <span className="text-accent-fg">
            java -jar bridge/dist/first-studio-bridge.jar
          </span>{" "}
          {tr("(ou use", "(or use")}{" "}<span className="text-slate-400">bridge/build-bridge.ps1</span>{" "}{tr("para gerar o JAR) e cole o Pair Code acima.", "to build the JAR) and paste the Pair Code above.")}
        </p>
      )}

      {team <= 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/50 bg-amber-950/25 px-3 py-2.5 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              {tr("Equipe", "Team")}{" "}<strong>#0</strong>{tr(": defina o número da equipe para descobrir", ": set the team number to discover")}{" "}
              <code>10.TE.AM.2</code> / <code>roborio-TEAM-frc.local</code>{" "}{tr("via Ethernet e habilitar", "over Ethernet and enable")}{" "}
              <code>gradlew deploy</code>.
            </span>
          </div>
          {onChangeTeamNumber && (
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                max={99999}
                value={teamDraft}
                onChange={(e) => setTeamDraft(e.target.value)}
                className="h-8 w-28 font-mono text-xs"
                placeholder="Ex: 9460"
              />
              <Button size="sm" variant="outline" onClick={handleSaveTeam}>
                {tr("Salvar Equipe", "Save Team")}
              </Button>
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <p className="rounded border border-rose-500/60 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </p>
      )}

      {token && (
        <div className="space-y-3 border-t border-hairline pt-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={Boolean(runningTask)}
                onClick={() => void handleRunTask("build")}
              >
                <Hammer className="h-3.5 w-3.5 text-sky-300" />
                gradlew build
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={Boolean(runningTask)}
                onClick={() => void handleRunTask("simulateJava")}
              >
                <Play className="h-3.5 w-3.5 text-emerald-300" />
                gradlew simulateJava
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={Boolean(runningTask)}
                onClick={() => void handleRunTask("deploy")}
              >
                <Rocket className="h-3.5 w-3.5" />
                gradlew deploy
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={customHost}
                onChange={(e) => handleSaveCustomHost(e.target.value)}
                className="h-8 w-44 font-mono text-xs"
                placeholder={tr("IP manual (ex: 169.254.x.x)", "Manual IP (e.g. 169.254.x.x)")}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={probing}
                onClick={() => void handleProbeRio()}
              >
                <Wifi className="h-3.5 w-3.5 text-cyan-300" />
                {probing ? "Testando..." : `Testar Ethernet / roboRIO #${team}`}
              </Button>
              {rioStatus && (
                <Badge variant={rioStatus.reachable ? "success" : "destructive"} className="gap-1">
                  <Radio className="h-3 w-3" />
                  {formatRoboRioConnectionLabel(rioStatus)}
                </Badge>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-hairline bg-void px-3 py-2 font-mono text-[11px] text-slate-300 space-y-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1 text-cyan-300">
                <Cable className="h-3.5 w-3.5" />
                {tr("Alvos Ethernet:", "Ethernet targets:")}
              </span>
              {teamIp && <span>{tr("Rádio/Estático:", "Radio/Static:")}{" "}{teamIp}</span>}
              {team > 0 && <span>{tr("Cabo Direto (mDNS): roborio-", "Direct Cable (mDNS): roborio-")}{team}-frc.local</span>}
              <span>USB: 172.22.11.2</span>
              {customHost.trim() && <span className="text-sky-300">Manual: {customHost.trim()}</span>}
            </div>
            {rioStatus && (
              <>
                <div className="text-slate-400">
                  {tr("Interfaces PC:", "PC interfaces:")}{" "}
                  {ethernetAdapters.length > 0
                    ? ethernetAdapters
                        .map(
                          (a) =>
                            `${a.name}: ${a.address}${a.linkLocal ? " (Cabo Direto 169.254)" : ""}`,
                        )
                        .join(" · ")
                    : tr("Nenhuma interface Ethernet/USB ativa encontrada (verifique o cabo RJ45).", "No active Ethernet/USB interface found (check the RJ45 cable).")}
                </div>
                {rioStatus.probeResults && rioStatus.probeResults.length > 0 && (
                  <div className="pt-1 space-y-0.5 border-t border-[#1e2c45]">
                    {rioStatus.probeResults.map((entry) => (
                      <div key={entry.host} className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={entry.reachable ? "text-emerald-400" : "text-rose-400"}>
                          {entry.reachable ? "✓" : "✗"}
                        </span>
                        <span className="text-slate-200">{entry.host}</span>
                        <span className="text-slate-400">— {getRoboRioProbeHint(entry)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {logs.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>
              {runningTask ? `Executando gradlew ${runningTask}...` : tr("Saída do Bridge", "Bridge Output")}
            </span>
            {lastExitCode !== null && (
              <Badge variant={lastExitCode === 0 ? "success" : "destructive"}>
                exit {lastExitCode}
              </Badge>
            )}
          </div>
          <pre
            ref={logContainerRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
            className="max-h-56 overflow-auto rounded-lg border border-hairline bg-[#070b12] p-3 font-mono text-[11px] leading-relaxed"
          >
            {logs.map((raw, i) => {
              const parsed = parseGradleErrorLine(raw);
              return (
                <div
                  key={`log-${i}`}
                  className={parsed.isError ? "text-rose-300 bg-rose-950/30 px-1 rounded" : "text-slate-300"}
                >
                  {parsed.line}
                </div>
              );
            })}
          </pre>
        </div>
      )}
    </Card>
  );
}
