"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Download, FileCode2, Folder, FolderOpen, FolderSync, Rocket, Unlink } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useProject } from "@/context/project-context";
import { getRequiredVendordeps } from "@/lib/generator";
import {
  applyFolderSyncPlan,
  clearDirectoryHandle,
  ensureReadWritePermission,
  isFileSystemAccessSupported,
  loadDirectoryHandle,
  pickLocalDirectory,
  prepareFolderSyncPlan,
  readTextFile,
  saveDirectoryHandle,
  type ConflictResolution,
  type FolderSyncPlan,
  type NativeDirectoryHandle,
} from "@/lib/local-folder";
import { parseProjectWithMigration } from "@/lib/schema/migrations";
import { BridgeDeployPanel } from "./bridge-deploy-panel";
import { LocalSyncDialog } from "./local-sync-dialog";

// Monaco (~MBs) loads only when the Code tab opens.
const MonacoCodeViewer = dynamic(() => import("./monaco-code-viewer").then((mod) => mod.MonacoCodeViewer), {
  ssr: false,
  loading: () => <div className="flex-1 min-w-0 animate-pulse bg-[#090e18]" />,
});

interface TreeNode {
  folders: Record<string, TreeNode>;
  files: { name: string; fullPath: string }[];
}

function buildTree(paths: string[]): TreeNode {
  const root: TreeNode = { folders: {}, files: [] };
  for (const fullPath of paths) {
    const parts = fullPath.split("/").filter(Boolean);
    let node = root;
    parts.forEach((part, idx) => {
      if (idx === parts.length - 1) {
        node.files.push({ name: part, fullPath });
      } else {
        if (!node.folders[part]) node.folders[part] = { folders: {}, files: [] };
        node = node.folders[part];
      }
    });
  }
  return root;
}

function TreeBranch({
  node,
  activePath,
  onSelect,
  depth = 0,
}: {
  node: TreeNode;
  activePath: string;
  onSelect: (path: string) => void;
  depth?: number;
}) {
  const folderNames = Object.keys(node.folders).sort();
  const files = [...node.files].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <ul className={depth > 0 ? "ml-2 border-l border-hairline pl-2" : ""}>
      {folderNames.map((folder) => {
        let label = folder;
        let current = node.folders[folder];
        while (current.files.length === 0) {
          const subFolders = Object.keys(current.folders);
          if (subFolders.length !== 1) break;
          label += `/${subFolders[0]}`;
          current = current.folders[subFolders[0]];
        }
        return (
          <li key={folder} className="mt-1">
            <div
              title={label}
              className="flex items-center gap-1.5 px-1.5 py-0.5 text-xs font-mono text-slate-400"
            >
              <Folder className="h-3.5 w-3.5 text-accent-bright shrink-0" />
              <span className="truncate">{label}</span>
            </div>
            <TreeBranch
              node={current}
              activePath={activePath}
              onSelect={onSelect}
              depth={depth + 1}
            />
          </li>
        );
      })}
      {files.map((file) => (
        <li key={file.fullPath}>
          <button
            type="button"
            title={file.name}
            onClick={() => onSelect(file.fullPath)}
            className={`w-full flex items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs font-mono transition-colors cursor-pointer ${
              activePath === file.fullPath
                ? "bg-accent text-white"
                : "text-slate-300 hover:bg-elevated"
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5 text-accent-fg shrink-0" />
            <span className="truncate">{file.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CodeTab({
  onDownloadZip,
  exporting,
  openBridgeSignal = 0,
  deploySignal = 0,
}: {
  onDownloadZip: () => void;
  exporting: boolean;
  openBridgeSignal?: number;
  deploySignal?: number;
}) {
  const {
    project,
    generatedFiles,
    selectedFilePath,
    setSelectedFilePath,
    loadProject,
    updateProject,
    issues,
    t, tr,
  } = useProject();

  const [fsSupported, setFsSupported] = useState(false);
  const [dirHandle, setDirHandle] = useState<NativeDirectoryHandle | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [syncPlan, setSyncPlan] = useState<FolderSyncPlan | null>(null);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showBridge, setShowBridge] = useState(false);
  const [folderFeedback, setFolderFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (openBridgeSignal > 0 || deploySignal > 0) {
      setShowBridge(true);
    }
  }, [openBridgeSignal, deploySignal]);

  useEffect(() => {
    const supported = isFileSystemAccessSupported();
    setFsSupported(supported);
    if (!supported) return;

    void loadDirectoryHandle().then(async (saved) => {
      if (!saved) return;
      setDirHandle(saved);
      const granted = await ensureReadWritePermission(saved, false);
      setNeedsReconnect(!granted);
    });
  }, []);

  const fileMap = useMemo(
    () => new Map(generatedFiles.map((f) => [f.path, f.content])),
    [generatedFiles],
  );

  const activePath =
    selectedFilePath && fileMap.has(selectedFilePath)
      ? selectedFilePath
      : (generatedFiles[0]?.path ?? "");
  const activeContent = fileMap.get(activePath) ?? "";

  const tree = useMemo(
    () => buildTree(generatedFiles.map((f) => f.path)),
    [generatedFiles],
  );

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const vendordeps = useMemo(() => getRequiredVendordeps(project), [project]);

  const ensureActiveHandle = async (): Promise<NativeDirectoryHandle | null> => {
    const target = dirHandle ?? (await pickLocalDirectory());
    const ok = await ensureReadWritePermission(target, true);
    if (!ok) {
      setFolderFeedback(tr("Permissão de leitura/escrita negada para a pasta.", "Read/write permission denied for the folder."));
      return null;
    }
    await saveDirectoryHandle(target);
    setDirHandle(target);
    setNeedsReconnect(false);
    return target;
  };

  const handleConnectFolder = async () => {
    setFolderFeedback(null);
    try {
      const picked =
        dirHandle && needsReconnect ? dirHandle : await pickLocalDirectory();
      const ok = await ensureReadWritePermission(picked, true);
      if (!ok) {
        setFolderFeedback(tr("Permissão negada pelo navegador.", "Permission denied by the browser."));
        return;
      }
      await saveDirectoryHandle(picked);
      setDirHandle(picked);
      setNeedsReconnect(false);

      const jsonText = await readTextFile(picked, "ciprix-project.json");
      if (jsonText) {
        setFolderFeedback(
          tr(`Pasta "${picked.name}" conectada (contém ciprix-project.json — clique em Abrir ou Salvar).`, `Folder "${picked.name}" connected (contains ciprix-project.json — click Open or Save).`),
        );
      } else {
        setFolderFeedback(
          tr(`Pasta "${picked.name}" conectada. Clique em "Salvar na pasta" para gravar o projeto.`, `Folder "${picked.name}" connected. Click "Save to folder" to write the project.`),
        );
      }
    } catch {
      // Cancelled by user
    }
  };

  const handleLoadFromFolder = async () => {
    setFolderFeedback(null);
    try {
      const handle = await ensureActiveHandle();
      if (!handle) return;
      const jsonText = await readTextFile(handle, "ciprix-project.json");
      if (!jsonText) {
        setFolderFeedback(tr(`Nenhum ciprix-project.json encontrado em "${handle.name}".`, `No ciprix-project.json found in "${handle.name}".`));
        return;
      }
      const parsed = parseProjectWithMigration(JSON.parse(jsonText));
      if (!parsed.ok) {
        setFolderFeedback(tr("Arquivo ciprix-project.json inválido nesta pasta.", "Invalid ciprix-project.json file in this folder."));
        return;
      }
      loadProject(parsed.data);
      setFolderFeedback(tr(`Projeto carregado de "${handle.name}".`, `Project loaded from "${handle.name}".`));
    } catch (err) {
      setFolderFeedback(
        err instanceof Error ? err.message : tr("Falha ao abrir projeto da pasta.", "Failed to open project from folder."),
      );
    }
  };

  const handleOpenSyncDialog = async () => {
    setFolderFeedback(null);
    try {
      const handle = await ensureActiveHandle();
      if (!handle) return;
      const plan = await prepareFolderSyncPlan(handle, project);
      setSyncPlan(plan);
      setSyncDialogOpen(true);
    } catch (err) {
      setFolderFeedback(
        err instanceof Error ? err.message : tr("Falha ao preparar sincronização.", "Failed to prepare sync."),
      );
    }
  };

  const handleConfirmSync = async (
    resolutions: Record<string, ConflictResolution>,
  ) => {
    if (!dirHandle || !syncPlan) return;
    setSyncing(true);
    try {
      const res = await applyFolderSyncPlan(
        dirHandle,
        project.project.name,
        syncPlan,
        resolutions,
      );
      setSyncDialogOpen(false);
      setFolderFeedback(
        tr(`Sincronizado em "${dirHandle.name}": ${res.writtenCount} gravados`, `Synced to "${dirHandle.name}": ${res.writtenCount} written`) +
          (res.preservedCustomFileCount > 0
            ? tr(`, ${res.preservedCustomFileCount} com blocos custom preservados`, `, ${res.preservedCustomFileCount} with custom blocks preserved`)
            : "") +
          (res.skippedConflicts > 0 ? tr(`, ${res.skippedConflicts} mantidos do disco.`, `, ${res.skippedConflicts} kept from disk.`) : "."),
      );
    } catch (err) {
      setFolderFeedback(err instanceof Error ? err.message : tr("Erro ao gravar na pasta.", "Error writing to folder."));
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnectFolder = async () => {
    await clearDirectoryHandle();
    setDirHandle(null);
    setNeedsReconnect(false);
    setFolderFeedback(null);
  };

  const handleAutoSyncBeforeBridge = async (): Promise<boolean> => {
    if (!dirHandle) return true;
    const plan = await prepareFolderSyncPlan(dirHandle, project);
    const hasConflict = plan.entries.some((e) => e.status === "conflict");
    if (hasConflict) {
      setSyncPlan(plan);
      setSyncDialogOpen(true);
      return false;
    }
    await applyFolderSyncPlan(dirHandle, project.project.name, plan, {});
    return true;
  };

  return (
    <div className="space-y-6">
      <Card data-tour="export-actions" className="p-5">
        <PageHeader
          title={tr("Exportar Projeto", "Export Project")}
          description={tr("Revise os arquivos Ciprix 2026.3.0 gerados e baixe o projeto pronto para WPILib.", "Review the generated Ciprix 2026.3.0 files and download the WPILib-ready project.")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
            {fsSupported && (
              <>
                {!dirHandle || needsReconnect ? (
                  <Button size="sm" variant="outline" onClick={() => void handleConnectFolder()}>
                    <FolderOpen className="h-4 w-4 text-accent-bright" />
                    {dirHandle && needsReconnect
                      ? `Reconectar ${dirHandle.name}`
                      : tr("Conectar pasta local", "Connect local folder")}
                  </Button>
                ) : (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void handleLoadFromFolder()}>
                      <FolderOpen className="h-4 w-4 text-slate-300" />
                      {tr("Abrir (", "Open (")}{dirHandle.name})
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={errorCount > 0}
                      onClick={() => void handleOpenSyncDialog()}
                    >
                      <FolderSync className="h-4 w-4 text-emerald-300" />
                      {tr("Salvar na pasta", "Save to folder")}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title={tr("Desconectar pasta local", "Disconnect local folder")}
                      onClick={() => void handleDisconnectFolder()}
                    >
                      <Unlink className="h-4 w-4 text-slate-400" />
                    </Button>
                  </>
                )}
              </>
            )}

            <Button
              size="sm"
              variant={showBridge ? "secondary" : "outline"}
              disabled={errorCount > 0}
              onClick={() => setShowBridge((v) => !v)}
            >
              <Rocket className="h-4 w-4 text-cyan-300" />
              {tr("Enviar ao Robô (Bridge)", "Deploy to Robot (Bridge)")}
            </Button>

            <Button
              size="md"
              variant="primary"
              onClick={onDownloadZip}
              disabled={exporting || errorCount > 0}
            >
              <Download className="h-4 w-4" />
              {exporting ? t("header.exporting") : t("code.download_zip")}
            </Button>
          </div>
        }
      />
      </Card>

      {folderFeedback && (
        <div className="rounded-lg border border-accent-border/60 bg-surface px-4 py-2.5 text-xs text-slate-200">
          {folderFeedback}
        </div>
      )}

      {showBridge && (
        <BridgeDeployPanel
          project={project}
          hasLocalFolder={Boolean(dirHandle && !needsReconnect)}
          deploySignal={deploySignal}
          onSyncLocalBeforeRun={handleAutoSyncBeforeBridge}
          onChangeTeamNumber={(teamNumber) =>
            updateProject((prev) => ({
              ...prev,
              project: { ...prev.project, teamNumber },
            }))
          }
        />
      )}

      {/* Metrics Strip Card */}
      <Card className="px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="text-slate-400">{tr("Equipe:", "Team:")}{" "}</span>
              <strong className="text-white">#{project.project.teamNumber}</strong>
            </div>
            <div>
              <span className="text-slate-400">{tr("Arquivos:", "Files:")}{" "}</span>
              <strong className="text-white">{generatedFiles.length}</strong>
            </div>
            <div>
              <span className="text-slate-400">Vendordeps: </span>
              <strong className="text-accent-fg">
                {vendordeps.map((d) => d.replace(".json", "")).join(" · ")}
              </strong>
            </div>
          </div>

          <Badge variant={errorCount === 0 ? "success" : "destructive"}>
            {errorCount === 0 ? tr("Validação OK", "Validation OK") : `${errorCount} ${tr("erros", "errors")}`}
          </Badge>
        </div>
      </Card>

      {/* File Tree + CodeViewer Card */}
      <Card className="flex h-[600px] min-h-[600px] overflow-hidden">
        <div className="w-[320px] lg:w-[350px] shrink-0 overflow-auto border-r border-hairline bg-panel p-3">
          <TreeBranch node={tree} activePath={activePath} onSelect={setSelectedFilePath} />
        </div>
        <MonacoCodeViewer filePath={activePath} content={activeContent} className="flex-1 min-w-0" />
      </Card>

      <LocalSyncDialog
        open={syncDialogOpen}
        onOpenChange={setSyncDialogOpen}
        folderName={dirHandle?.name ?? "local"}
        plan={syncPlan}
        applying={syncing}
        onConfirm={handleConfirmSync}
      />
    </div>
  );
}
