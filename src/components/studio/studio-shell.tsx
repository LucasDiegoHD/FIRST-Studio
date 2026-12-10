"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import * as m from "motion/react-m";
import { toast, Toaster } from "sonner";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Popover from "@radix-ui/react-popover";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  AlertTriangle,
  Award,
  CheckCircle,
  FolderOpen,
  Gamepad2,
  GitBranch,
  Globe,
  GraduationCap,
  Home,
  Keyboard,
  LayoutGrid,
  LayoutTemplate,
  Map as MapIcon,
  Package,
  PanelLeft,
  Redo2,
  Rocket,
  Route,
  Save,
  Search,
  Settings2,
  Trash2,
  Undo2,
  WifiOff,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProject } from "@/context/project-context";
import { useBridgeStatus } from "@/hooks/useBridgeStatus";
import { exportProjectZip } from "@/lib/generator/zip-exporter";
import {
  actionToTab,
  isEditableTarget,
  resolveShortcutAction,
  SHORTCUT_GUIDE,
} from "@/lib/keyboard-shortcuts";
import {
  getMotorVendorMeta,
  isMotorSubsystem,
  isPwmMotorVendor,
  type SubsystemConfig,
} from "@/lib/schema/ciprix-project";
import { parseProjectWithMigration } from "@/lib/schema/migrations";
import { isUntouchedDefaultSkeleton } from "@/lib/presets/skeleton";
import {
  loadTutorialProgress,
  saveTutorialProgress,
  TUTORIAL_STEPS,
} from "@/lib/tutorial/steps";
import type { StudioTab } from "@/lib/validator";
import { cn } from "@/lib/utils";
import { CommandPalette } from "./command-palette";
import { ProjectSettingsDialog } from "./project-settings-dialog";
import { RobotFlowView } from "./robot-flow-view";

// Heavy tabs load on demand so the studio opens faster; chunks are prefetched on idle below.
const loadArena = () => import("./arena-tab");
const loadAutonomous = () => import("./autonomous-tab");
const loadCode = () => import("./code-tab");
const loadControls = () => import("./controls-tab");
const loadStates = () => import("./states-view");
const tabLoading = () => <div className="h-[60vh] animate-pulse rounded-xl bg-panel/60" />;
const ArenaTab = dynamic(() => loadArena().then((mod) => mod.ArenaTab), { loading: tabLoading });
const AutonomousTab = dynamic(() => loadAutonomous().then((mod) => mod.AutonomousTab), { loading: tabLoading });
const CodeTab = dynamic(() => loadCode().then((mod) => mod.CodeTab), { loading: tabLoading });
const ControlsTab = dynamic(() => loadControls().then((mod) => mod.ControlsTab), { loading: tabLoading });
const StatesView = dynamic(() => loadStates().then((mod) => mod.StatesView), { loading: tabLoading });
import { TutorialOverlay } from "./tutorial-overlay";

type GuidedStep = "robot" | "states" | "arena" | "controls" | "autonomous" | "export";

function tabToStep(tab: StudioTab): GuidedStep {
  if (tab === "fsm" || tab === "superstructure") return "states";
  if (tab === "arena") return "arena";
  if (tab === "controls") return "controls";
  if (tab === "autonomous") return "autonomous";
  if (tab === "code") return "export";
  return "robot";
}

export function StudioShell({
  activeRoute = "studio",
  children,
}: {
  activeRoute?: "studio" | "credits";
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const {
    project,
    locale,
    setLocale,
    t,
    activeTab,
    setActiveTab,
    selectedSubsystemId,
    setSelectedSubsystemId,
    issues,
    generatedFiles,
    focusRequest,
    focusIssue,
    highlightField,
    loadProject,
    duplicateSubsystem,
    removeSubsystem,
    removeDrivetrain,
    reorderSubsystems,
    resetToSkeleton,
    resetToBlank,
    resetToCompetition,
    undo,
    redo,
    canUndo,
    canRedo, tr,
  } = useProject();

  const navigateToTab = useCallback(
    (tab: StudioTab) => {
      setActiveTab(tab);
      if (activeRoute !== "studio") {
        router.push("/studio");
      }
    },
    [activeRoute, router, setActiveTab],
  );

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [pendingDeleteSub, setPendingDeleteSub] = useState<SubsystemConfig | null>(null);
  const [exporting, setExporting] = useState(false);
  const [bridgeOpenSignal, setBridgeOpenSignal] = useState(0);
  const [bridgeDeploySignal, setBridgeDeploySignal] = useState(0);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialStepIdx, setTutorialStepIdx] = useState(0);
  const [tutorialCompleted, setTutorialCompleted] = useState(false);
  const [tutorialHydrated, setTutorialHydrated] = useState(false);
  const [advHardwareSignal, setAdvHardwareSignal] = useState(0);
  const [autoPlaySignal, setAutoPlaySignal] = useState(0);
  const [forcedFsmTab, setForcedFsmTab] = useState<{
    tab: "states" | "requests" | "bindings";
    seq: number;
  } | null>(null);
  const bridgeStatus = useBridgeStatus(project.project.teamNumber);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback(
    (text: string, tone: "ok" | "err" = "ok", canUndoAction = false) => {
      (tone === "err" ? toast.error : toast)(text, {
        duration: canUndoAction ? 4000 : 3000,
        action: canUndoAction ? { label: t("toast.undo_action"), onClick: () => undo() } : undefined,
      });
    },
    [t, undo],
  );

  const handleDuplicateSubsystem = useCallback(
    (sub: SubsystemConfig) => {
      duplicateSubsystem(sub.id);
      showToast(t("toast.duplicated"), "ok", true);
    },
    [duplicateSubsystem, showToast, t],
  );

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const currentStep = tabToStep(activeTab);

  const syncStudioToTutorialStep = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, idx));
      const step = TUTORIAL_STEPS[clamped];
      if (!step) return;

      if (step.tab === "project") {
        if (activeRoute !== "studio") router.push("/studio");
        setSettingsOpen(true);
        return;
      }

      setSettingsOpen(false);
      navigateToTab(step.tab);

      if (step.id === "autonomous") {
        setAutoPlaySignal((n) => n + 1);
        return;
      }

      if (step.id === "drivetrain") {
        setSelectedSubsystemId("drivetrain");
        return;
      }

      if (step.id === "subsystem-hardware" || step.id === "sensors" || step.fsmInnerTab) {
        const currentMotor =
          project.subsystems.find((s) => s.id === selectedSubsystemId && isMotorSubsystem(s)) ??
          project.subsystems.find(isMotorSubsystem);
        if (currentMotor) {
          setSelectedSubsystemId(currentMotor.id);
        }
        if (step.openAdvancedHardware) {
          setAdvHardwareSignal((n) => n + 1);
        }
        if (step.fsmInnerTab) {
          setForcedFsmTab({ tab: step.fsmInnerTab, seq: Date.now() });
        }
      }
    },
    [
      activeRoute,
      navigateToTab,
      project.subsystems,
      router,
      selectedSubsystemId,
      setSelectedSubsystemId,
    ],
  );

  useEffect(() => {
    const id = setTimeout(() => {
      for (const load of [loadStates, loadControls, loadAutonomous, loadArena, loadCode]) void load();
    }, 1500);
    return () => clearTimeout(id);
  }, []);

  const didHydrateSyncRef = useRef(false);
  useEffect(() => {
    const saved = loadTutorialProgress();
    setTutorialStepIdx(saved.stepIndex);
    setTutorialCompleted(saved.completed);
    setTutorialHydrated(true);
    if (saved.active && !saved.completed) {
      setTutorialOpen(true);
      if (!didHydrateSyncRef.current) {
        didHydrateSyncRef.current = true;
        syncStudioToTutorialStep(saved.stepIndex);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!tutorialHydrated) return;
    saveTutorialProgress({
      stepIndex: tutorialStepIdx,
      completed: tutorialCompleted,
      active: tutorialOpen,
    });
  }, [tutorialHydrated, tutorialStepIdx, tutorialCompleted, tutorialOpen]);

  const prevTutorialSubCountRef = useRef(project.subsystems.length);
  useEffect(() => {
    const prevCount = prevTutorialSubCountRef.current;
    prevTutorialSubCountRef.current = project.subsystems.length;
    if (!tutorialOpen || project.subsystems.length <= prevCount) return;
    if (TUTORIAL_STEPS[tutorialStepIdx]?.id === "subsystem-hardware") {
      const firstMotor = project.subsystems.find(isMotorSubsystem);
      if (firstMotor) {
        setSelectedSubsystemId(firstMotor.id);
        setAdvHardwareSignal((n) => n + 1);
      }
    }
  }, [project.subsystems, setSelectedSubsystemId, tutorialOpen, tutorialStepIdx]);

  const handleSaveJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ciprix-project.json";
    a.click();
    URL.revokeObjectURL(url);
    showToast(t("toast.saved"));
  }, [project, showToast, t]);

  const handleDownloadZip = useCallback(async () => {
    setExporting(true);
    try {
      const blob = await exportProjectZip(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project.project.name || "first-studio-robot"}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(t("toast.zip_ready"));
    } catch {
      showToast(t("toast.zip_error"), "err");
    } finally {
      setExporting(false);
    }
  }, [project, showToast, t]);

  useEffect(() => {
    // Com a Tração selecionada, os atalhos de subsistema não podem cair no 1º subsistema.
    const dtSelected = selectedSubsystemId === "drivetrain" && Boolean(project.drivetrain?.enabled);
    const selectedSub = dtSelected
      ? null
      : (project.subsystems.find((s) => s.id === selectedSubsystemId) ??
        project.subsystems[0] ??
        null);

    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveShortcutAction(
        {
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
        },
        {
          activeRoute,
          currentStep,
          hasSelectedSubsystem: Boolean(selectedSub) || dtSelected,
          hasOpenModal: Boolean(
            settingsOpen || paletteOpen || shortcutsOpen || pendingDeleteSub || checklistOpen,
          ),
          isEditable: isEditableTarget(e.target),
        },
      );
      if (!action) return;

      e.preventDefault();

      const nextTab = actionToTab(action);
      if (nextTab) {
        navigateToTab(nextTab);
        return;
      }

      switch (action) {
        case "palette":
          setPaletteOpen((v) => !v);
          break;
        case "shortcutsHelp":
          setShortcutsOpen((v) => !v);
          break;
        case "saveJson":
          handleSaveJson();
          break;
        case "exportZip":
          if (!exporting && errorCount === 0) void handleDownloadZip();
          break;
        case "undo":
          if (canUndo) {
            undo();
            showToast(t("toast.undone"));
          }
          break;
        case "redo":
          if (canRedo) {
            redo();
            showToast(t("toast.redone"));
          }
          break;
        case "deleteSubsystem":
          if (dtSelected) {
            removeDrivetrain();
            showToast(t("toast.deleted"), "ok", true);
          } else if (selectedSub) setPendingDeleteSub(selectedSub);
          break;
        case "duplicateSubsystem":
          if (selectedSub) handleDuplicateSubsystem(selectedSub);
          break;
        case "prevSubsystem":
        case "nextSubsystem": {
          if (!selectedSub || project.subsystems.length <= 1) break;
          const idx = project.subsystems.findIndex((s) => s.id === selectedSub.id);
          const delta = action === "prevSubsystem" ? -1 : 1;
          const nextIdx = (idx + delta + project.subsystems.length) % project.subsystems.length;
          setSelectedSubsystemId(project.subsystems[nextIdx].id);
          break;
        }
        case "moveSubsystemLeft":
        case "moveSubsystemRight": {
          if (!selectedSub || project.subsystems.length <= 1) break;
          const idx = project.subsystems.findIndex((s) => s.id === selectedSub.id);
          const targetIdx = idx + (action === "moveSubsystemLeft" ? -1 : 1);
          if (targetIdx < 0 || targetIdx >= project.subsystems.length) break;
          const ids = project.subsystems.map((s) => s.id);
          const [moved] = ids.splice(idx, 1);
          ids.splice(targetIdx, 0, moved);
          reorderSubsystems(ids);
          break;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeRoute,
    canRedo,
    canUndo,
    checklistOpen,
    currentStep,
    errorCount,
    exporting,
    handleDownloadZip,
    handleDuplicateSubsystem,
    handleSaveJson,
    navigateToTab,
    paletteOpen,
    pendingDeleteSub,
    project.drivetrain?.enabled,
    project.subsystems,
    redo,
    removeDrivetrain,
    reorderSubsystems,
    selectedSubsystemId,
    setSelectedSubsystemId,
    settingsOpen,
    shortcutsOpen,
    showToast,
    t,
    undo,
  ]);

  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.tab === "project") {
      setSettingsOpen(true);
    }
    const targetPath = focusRequest.path;
    if (!targetPath) return;

    const timer = setTimeout(() => {
      const container = document.querySelector<HTMLElement>(
        `[data-field="${CSS.escape(targetPath)}"]`,
      );
      if (!container) return;
      container.scrollIntoView({ behavior: "smooth", block: "center" });
      const control = container.querySelector<HTMLElement>("input, select, button, textarea");
      control?.focus({ preventScroll: true });
      highlightField(targetPath);
    }, 90);

    return () => clearTimeout(timer);
  }, [focusRequest, highlightField]);

  const totalFsmStates = project.subsystems.reduce(
    (sum, s) => sum + (s.fsm?.states.length ?? 0),
    0,
  );
  const totalBindings =
    project.controls.pilotPriority.length + project.controls.copilotOverrides.length;

  const handleLoadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseProjectWithMigration(JSON.parse(text));
      if (!parsed.ok) throw new Error("Invalid schema");
      loadProject(parsed.data);
      showToast(t("toast.loaded"));
    } catch {
      showToast(t("toast.load_error"), "err");
    } finally {
      e.target.value = "";
    }
  };

  const navItems: {
    id: GuidedStep;
    tab: StudioTab;
    label: string;
    icon: React.ReactNode;
    badge: string;
    badgeVariant?: "default" | "success" | "destructive";
    shortcut: string;
  }[] = [
    {
      id: "robot",
      tab: "subsystems",
      label: tr("Editor do Robô", "Robot Editor"),
      icon: <LayoutGrid className="h-4 w-4 shrink-0" />,
      badge: String(project.subsystems.length),
      shortcut: "Alt+1",
    },
    {
      id: "states",
      tab: "fsm",
      label: tr("Estados & FSM", "States & FSM"),
      icon: <GitBranch className="h-4 w-4 shrink-0" />,
      badge: String(totalFsmStates),
      shortcut: "Alt+2",
    },
    {
      id: "controls",
      tab: "controls",
      label: tr("Controles", "Controls"),
      icon: <Gamepad2 className="h-4 w-4 shrink-0" />,
      badge: String(totalBindings),
      shortcut: "Alt+3",
    },
    {
      id: "autonomous",
      tab: "autonomous",
      label: tr("Autônomos", "Autos"),
      icon: <Route className="h-4 w-4 shrink-0" />,
      badge: project.autonomous?.enabled
        ? String(project.autonomous.routines.length)
        : "Off",
      shortcut: "Alt+4",
    },
    {
      id: "arena",
      tab: "arena",
      label: "Arena",
      icon: <MapIcon className="h-4 w-4 shrink-0" />,
      badge: String(project.zones?.length ?? 0),
      shortcut: "Alt+5",
    },
    {
      id: "export",
      tab: "code",
      label: tr("Exportar", "Export"),
      icon: <Package className="h-4 w-4 shrink-0" />,
      badge: errorCount === 0 ? "OK" : `${errorCount}!`,
      badgeVariant: errorCount === 0 ? "success" : "destructive",
      shortcut: "Alt+6",
    },
  ];

  const activeNav = navItems.find((n) => n.id === currentStep) ?? navItems[0];

  const renderSidebarBody = (collapsed: boolean, isMobile = false) => (
    <div className="flex h-full flex-col bg-panel bg-pattern text-slate-100">
      {/* Sidebar Brand Header */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-hairline",
          collapsed ? "justify-center px-2" : "justify-between px-4",
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-accent-border bg-accent font-headline text-sm font-bold text-white shadow-sm">
            FS
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate font-headline text-base font-bold text-white">
                {t("app.title")}
              </p>
              <p className="truncate font-mono text-[11px] text-accent-fg">Ciprix 2026.3.0</p>
            </div>
          )}
        </div>
        {isMobile && (
          <Button size="icon" variant="ghost" onClick={() => setMobileMenuOpen(false)}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Sidebar Nav Menu */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-1.5">
        <Tooltip.Root open={collapsed ? undefined : false}>
          <Tooltip.Trigger asChild>
            <Link
              href="/"
              onClick={() => {
                if (isMobile) setMobileMenuOpen(false);
              }}
              className={cn(
                "flex w-full items-center rounded-lg border border-transparent text-[13px] font-medium text-slate-300 hover:bg-elevated hover:text-white transition-all",
                collapsed ? "justify-center p-2.5" : "gap-2.5 px-3 py-2.5",
              )}
            >
              <Home className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{tr("Página Inicial", "Home")}</span>}
            </Link>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              side="right"
              sideOffset={8}
              className="z-50 rounded-md border border-accent-border bg-surface px-2.5 py-1.5 text-xs text-white shadow-xl"
            >
              {tr("Página Inicial", "Home")}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
        <div className="my-1.5 h-px bg-hairline" />
        {navItems.map((item) => {
          const active = activeRoute === "studio" && currentStep === item.id;
          const isExport = item.id === "export";
          const btn = (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                navigateToTab(item.tab);
                if (isMobile) setMobileMenuOpen(false);
              }}
              className={cn(
                "relative flex w-full items-center rounded-lg text-[13px] font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer",
                collapsed ? "justify-center p-2.5" : "justify-between px-3 py-2.5",
                isExport
                  ? cn(
                      "border border-white bg-white font-semibold text-void shadow-sm hover:bg-slate-200",
                      active && "ring-2 ring-accent-bright ring-offset-1 ring-offset-panel",
                    )
                  : active
                    ? "bg-accent border border-accent-border text-white shadow-sm"
                    : "border border-transparent text-slate-300 hover:bg-elevated hover:text-white",
              )}
            >
              {active && !collapsed && !isExport && (
                <m.span
                  layoutId="nav-indicator"
                  transition={{ type: "spring", stiffness: 500, damping: 38 }}
                  className="absolute left-0 top-1/2 -mt-2.5 h-5 w-1 rounded-r-full bg-accent-bright"
                />
              )}
              <span className="flex items-center gap-2.5 min-w-0">
                {item.icon}
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && (
                <Badge
                  variant={item.badgeVariant ?? (active ? "default" : "secondary")}
                  className="px-2 py-0 text-[11px]"
                >
                  {item.badge}
                </Badge>
              )}
            </button>
          );

          const node = !collapsed ? (
            btn
          ) : (
            <Tooltip.Root key={item.id}>
              <Tooltip.Trigger asChild>{btn}</Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="right"
                  sideOffset={8}
                  className="z-50 rounded-md border border-accent-border bg-surface px-2.5 py-1.5 text-xs text-white shadow-xl"
                >
                  <span>{item.label}</span>
                  <span className="ml-2 font-mono text-[10px] text-slate-400">{item.shortcut}</span>
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          );

          if (!isExport) return node;
          return (
            <React.Fragment key={item.id}>
              <div className="my-3 border-t border-hairline" />
              {node}
            </React.Fragment>
          );
        })}

        <div className="my-3 border-t border-hairline" />

        <Tooltip.Root open={collapsed ? undefined : false}>
          <Tooltip.Trigger asChild>
            <Link
              href="/credits"
              onClick={() => {
                if (isMobile) setMobileMenuOpen(false);
              }}
              className={cn(
                "relative flex w-full items-center rounded-lg text-[13px] font-medium transition-all",
                collapsed ? "justify-center p-2.5" : "gap-2.5 px-3 py-2.5",
                activeRoute === "credits"
                  ? "bg-accent border border-accent-border text-white shadow-sm"
                  : "border border-transparent text-slate-300 hover:bg-elevated hover:text-white",
              )}
            >
              {activeRoute === "credits" && !collapsed && (
                <m.span
                  layoutId="nav-indicator"
                  transition={{ type: "spring", stiffness: 500, damping: 38 }}
                  className="absolute left-0 top-1/2 -mt-2.5 h-5 w-1 rounded-r-full bg-accent-bright"
                />
              )}
              <Award className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{t("nav.credits")}</span>}
            </Link>
          </Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content
              side="right"
              sideOffset={8}
              className="z-50 rounded-md border border-accent-border bg-surface px-2.5 py-1.5 text-xs text-white shadow-xl"
            >
              {t("nav.credits")}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </nav>

      {/* Sidebar Project Footer */}
      <div className="shrink-0 border-t border-hairline p-3">
        <button
          type="button"
          onClick={() => {
            setSettingsOpen(true);
            if (isMobile) setMobileMenuOpen(false);
          }}
          title={tr("Configurações do projeto", "Project settings")}
          aria-label={tr("Abrir configurações do projeto", "Open project settings")}
          className={cn(
            "group w-full rounded-lg border border-hairline bg-surface hover:border-accent-border hover:bg-elevated transition-all cursor-pointer text-left",
            collapsed ? "flex flex-col items-center gap-1 p-2" : "p-3 space-y-1",
          )}
        >
          {collapsed ? (
            <>
              <Settings2 className="h-3.5 w-3.5 text-slate-400 group-hover:text-white" />
              <span className="font-mono text-xs font-bold text-accent-fg">
                #{project.project.teamNumber}
              </span>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-headline text-sm font-semibold text-white">
                  {project.project.name}
                </span>
                <span className="font-mono text-xs text-accent-fg">
                  #{project.project.teamNumber}
                </span>
              </div>
              <p className="font-mono text-[11px] text-slate-400">
                {generatedFiles.length} {t("status.files")} ·{" "}
                <span className={errorCount > 0 ? "text-rose-400" : "text-emerald-400"}>
                  {errorCount} {t("status.errors")}
                </span>
              </p>
              <p className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-accent-fg group-hover:text-white">
                <Settings2 className="h-3 w-3 shrink-0" />
                {tr("Configurações do projeto", "Project settings")}
              </p>
            </>
          )}
        </button>
      </div>
    </div>
  );

  const activeTutorialStepId = tutorialOpen ? TUTORIAL_STEPS[tutorialStepIdx]?.id : undefined;

  return (
    <div className="flex h-screen overflow-hidden bg-void text-fg">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          "hidden md:flex shrink-0 flex-col border-r border-hairline transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
          sidebarCollapsed ? "w-[72px]" : "w-64",
        )}
      >
        {renderSidebarBody(sidebarCollapsed)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden bg-void/80 backdrop-blur-xs animate-fade-in"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-68 h-full border-r border-hairline animate-slide-in-left"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex flex-1 flex-col min-w-0 h-screen overflow-hidden">
        {/* Sticky Top Header Bar */}
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-panel/90 bg-pattern px-4 lg:px-6 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              size="icon"
              variant="outline"
              aria-label={tr("Recolher barra lateral", "Toggle Sidebar")}
              onClick={() => {
                if (typeof window !== "undefined" && window.innerWidth < 768) {
                  setMobileMenuOpen((v) => !v);
                } else {
                  setSidebarCollapsed((v) => !v);
                }
              }}
            >
              <PanelLeft className="h-4 w-4" />
            </Button>

            <div className="flex items-center gap-2.5 min-w-0">
              <span className="truncate font-headline text-base font-semibold text-white">
                {activeRoute === "credits" ? t("nav.credits") : activeNav.label}
              </span>
              <Badge variant="outline" className="hidden sm:inline-flex">
                {project.project.name} #{project.project.teamNumber}
              </Badge>
            </div>
          </div>

          {/* EditorHeader Utility Cluster */}
          <div className="flex items-center gap-1.5">
            {/* Guided Tutorial Trigger */}
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button
                  data-tour="tutorial-trigger"
                  size="sm"
                  variant={tutorialOpen ? "primary" : "outline"}
                  onClick={() => {
                    if (tutorialOpen) {
                      setTutorialOpen(false);
                      return;
                    }
                    const nextIdx = tutorialCompleted ? 0 : tutorialStepIdx;
                    if (tutorialCompleted) {
                      setTutorialStepIdx(0);
                      setTutorialCompleted(false);
                    }
                    if (nextIdx === 0 && isUntouchedDefaultSkeleton(project)) {
                      resetToBlank();
                    }
                    setTutorialOpen(true);
                    syncStudioToTutorialStep(nextIdx);
                  }}
                  className="gap-1.5 px-2.5"
                >
                  <GraduationCap className="h-3.5 w-3.5 text-sky-400" />
                  <span className="hidden sm:inline">{t("header.tutorial")}</span>
                  {!tutorialCompleted && (tutorialOpen || tutorialStepIdx > 0) && (
                    <span className="rounded bg-void/80 px-1.5 py-0 font-mono text-[10px] text-accent-fg">
                      {tutorialStepIdx + 1}/{TUTORIAL_STEPS.length}
                    </span>
                  )}
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 text-xs text-slate-100 shadow-lg"
                >
                  {t("header.tutorial_hint")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            {/* Templates Dropdown */}
            <DropdownMenu.Root>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <DropdownMenu.Trigger asChild>
                    <Button size="icon" variant="outline" aria-label={tr("Modelos", "Templates")}>
                      <LayoutTemplate className="h-4 w-4" />
                    </Button>
                  </DropdownMenu.Trigger>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    sideOffset={6}
                    className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 text-xs text-slate-100 shadow-lg"
                  >
                    {tr("Modelos de Projeto", "Project Templates")}
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>

              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 w-56 rounded-lg border border-line-hover bg-surface py-1.5 shadow-2xl text-[13px]"
                >
                  <DropdownMenu.Item
                    onSelect={() => {
                      resetToBlank();
                      showToast(t("header.preset_blank"), "ok", true);
                    }}
                    className="flex items-center justify-between px-3 py-2 text-slate-200 outline-none hover:bg-elevated cursor-pointer"
                  >
                    <span>{t("header.preset_blank")}</span>
                    <span className="font-mono text-[10px] text-slate-400">{tr("Vazio", "Blank")}</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => {
                      resetToSkeleton();
                      showToast(t("header.preset_skeleton"), "ok", true);
                    }}
                    className="flex items-center justify-between px-3 py-2 text-slate-200 outline-none hover:bg-elevated cursor-pointer"
                  >
                    <span>{t("header.preset_skeleton")}</span>
                    <span className="font-mono text-[10px] text-accent-fg">Roller</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => {
                      resetToCompetition();
                      showToast("Competition", "ok", true);
                    }}
                    className="flex items-center justify-between px-3 py-2 text-slate-200 outline-none hover:bg-elevated cursor-pointer"
                  >
                    <span>Competition</span>
                    <span className="font-mono text-[10px] text-emerald-400">Shooter · Hood</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

            {/* Health Checklist Popover */}
            <Popover.Root open={checklistOpen} onOpenChange={setChecklistOpen}>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <Popover.Trigger asChild>
                    <Button size="icon" variant="outline" className="relative" aria-label="Checklist">
                      {issues.length > 0 ? (
                        <AlertTriangle
                          className={cn(
                            "h-4 w-4",
                            errorCount > 0 ? "text-rose-400" : "text-amber-400",
                          )}
                        />
                      ) : (
                        <CheckCircle className="h-4 w-4 text-emerald-400" />
                      )}
                      {issues.length > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[10px] font-bold text-white">
                          {issues.length}
                        </span>
                      )}
                    </Button>
                  </Popover.Trigger>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    sideOffset={6}
                    className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 text-xs text-slate-100 shadow-lg"
                  >
                    {t("header.checklist")}
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>

              <Popover.Portal>
                <Popover.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 w-80 rounded-xl border border-accent-border/70 bg-surface p-3.5 shadow-2xl"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-headline text-sm font-semibold text-white">
                      {tr("Checklist do Robô", "Robot Checklist")}
                    </span>
                    <Badge variant={errorCount > 0 ? "destructive" : "success"}>
                      {errorCount === 0 ? "OK" : `${errorCount} erros`}
                    </Badge>
                  </div>
                  {issues.length === 0 ? (
                    <p className="text-[13px] text-emerald-300">{t("header.no_issues")}</p>
                  ) : (
                    <ul className="space-y-1.5 max-h-64 overflow-y-auto">
                      {issues.map((issue) => (
                        <li key={issue.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setChecklistOpen(false);
                              focusIssue(issue);
                              if (activeRoute !== "studio" && issue.tab !== "project") {
                                router.push("/studio");
                              }
                            }}
                            className="w-full rounded-md border border-hairline bg-panel px-3 py-2 text-left text-xs hover:border-accent-border hover:bg-elevated cursor-pointer"
                          >
                            <span
                              className={
                                issue.severity === "error" ? "text-rose-300" : "text-amber-300"
                              }
                            >
                              {issue.message}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button size="icon" variant="outline" onClick={handleSaveJson} aria-label={tr("Salvar JSON", "Save JSON")}>
                  <Save className="h-4 w-4" />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 text-xs text-slate-100"
                >
                  {t("header.save_json")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label={tr("Abrir JSON", "Load JSON")}
                >
                  <FolderOpen className="h-4 w-4" />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 text-xs text-slate-100"
                >
                  {t("header.load_json")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <span className="mx-1 hidden sm:inline-block h-6 w-px bg-hairline" />

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button size="icon" variant="outline" onClick={undo} disabled={!canUndo} aria-label={tr("Desfazer", "Undo")}>
                  <Undo2 className="h-4 w-4" />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 font-mono text-xs text-slate-100"
                >
                  {t("header.undo")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button size="icon" variant="outline" onClick={redo} disabled={!canRedo} aria-label={tr("Refazer", "Redo")}>
                  <Redo2 className="h-4 w-4" />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 font-mono text-xs text-slate-100"
                >
                  {t("header.redo")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => setPaletteOpen(true)}
                  aria-label={tr("Paleta de Comandos", "Command Palette")}
                >
                  <Search className="h-4 w-4" />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 font-mono text-xs text-slate-100"
                >
                  Ctrl+K
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <Button
                  size="icon"
                  variant="outline"
                  onClick={() => setShortcutsOpen(true)}
                  aria-label={t("shortcuts.title")}
                >
                  <Keyboard className="h-4 w-4" />
                </Button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 font-mono text-xs text-slate-100"
                >
                  {t("shortcuts.button")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            <Button
              size="sm"
              variant="outline"
              className="hidden sm:inline-flex font-mono px-2.5"
              onClick={() => setLocale(locale === "pt" ? "en" : "pt")}
            >
              <Globe className="h-3.5 w-3.5 mr-1" />
              {locale.toUpperCase()}
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleLoadFile}
              className="hidden"
            />

            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                {bridgeStatus.robotConnected ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={errorCount > 0}
                    onClick={() => {
                      navigateToTab("code");
                      setBridgeDeploySignal((n) => n + 1);
                    }}
                    className="ml-1 bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500/70"
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-200 animate-pulse shrink-0" />
                    <Rocket className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t("header.deploy_code")}</span>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigateToTab("code");
                      setBridgeOpenSignal((n) => n + 1);
                    }}
                    className="ml-1 border-line-hover bg-panel text-slate-300 hover:border-accent-border hover:text-white"
                  >
                    <span className="h-2 w-2 rounded-full bg-rose-400/90 shrink-0" />
                    <WifiOff className="h-3.5 w-3.5 text-slate-400" />
                    <span className="hidden sm:inline">{t("header.robot_disconnected")}</span>
                  </Button>
                )}
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded border border-accent-border bg-surface px-2.5 py-1 text-xs text-slate-100 shadow-lg"
                >
                  {bridgeStatus.robotConnected
                    ? `roboRIO conectado via ${bridgeStatus.mode === "usb" ? "USB" : "Ethernet"}: ${bridgeStatus.address}${
                        bridgeStatus.resolvedIp && bridgeStatus.resolvedIp !== bridgeStatus.address
                          ? ` (${bridgeStatus.resolvedIp})`
                          : ""
                      }${bridgeStatus.port ? ` :${bridgeStatus.port}` : ""}`
                    : t("header.robot_disconnected_hint")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 overflow-y-auto overflow-x-clip bg-void p-6 lg:p-8">
          <div
            key={activeRoute === "credits" ? "credits" : currentStep}
            className="mx-auto max-w-[1440px] space-y-6 animate-page-enter"
          >
            {activeRoute === "credits" && children ? (
              children
            ) : (
              <>
                {currentStep === "robot" && (
                  <RobotFlowView
                    onGoToStates={() => setActiveTab("fsm")}
                    onGoToControls={() => setActiveTab("controls")}
                    onRequestDeleteSubsystem={(sub) => setPendingDeleteSub(sub)}
                    onDuplicateSubsystem={handleDuplicateSubsystem}
                    forceShowAdvancedSignal={advHardwareSignal}
                  />
                )}
                {currentStep === "states" && (
                  <StatesView
                    initialTarget={activeTab === "superstructure" ? "superstructure" : "subsystem"}
                    forcedInnerTab={forcedFsmTab}
                  />
                )}
                {currentStep === "arena" && (
                  <ArenaTab tutorialPreview={activeTutorialStepId === "zones"} />
                )}
                {currentStep === "controls" && <ControlsTab />}
                {currentStep === "autonomous" && (
                  <AutonomousTab
                    autoPlaySignal={autoPlaySignal}
                    tutorialPreview={activeTutorialStepId === "autonomous"}
                  />
                )}
                {currentStep === "export" && (
                  <CodeTab
                    onDownloadZip={handleDownloadZip}
                    exporting={exporting}
                    openBridgeSignal={bridgeOpenSignal}
                    deploySignal={bridgeDeploySignal}
                  />
                )}
              </>
            )}
          </div>
        </main>
      </div>

      <ProjectSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        tutorialActive={tutorialOpen}
      />

      <TutorialOverlay
        open={tutorialOpen}
        stepIndex={tutorialStepIdx}
        onStepChange={(nextIdx) => {
          setTutorialStepIdx(nextIdx);
          setTutorialCompleted(false);
          syncStudioToTutorialStep(nextIdx);
        }}
        onClose={() => setTutorialOpen(false)}
        onComplete={() => {
          setTutorialOpen(false);
          setTutorialCompleted(true);
          setSettingsOpen(false);
          showToast(t("tutorial.completed_toast"));
        }}
        onResetSkeleton={() => {
          resetToSkeleton();
          showToast(t("header.preset_skeleton"), "ok", true);
        }}
        onResetBlank={() => {
          resetToBlank();
          showToast(t("header.preset_blank"), "ok", true);
        }}
        onDownloadZip={() => void handleDownloadZip()}
        exporting={exporting}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSaveJson={handleSaveJson}
        onLoadJson={() => fileInputRef.current?.click()}
        onDownloadZip={handleDownloadZip}
        onOpenProjectSettings={() => setSettingsOpen(true)}
      />

      <Dialog.Root
        open={pendingDeleteSub !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteSub(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-void/80 backdrop-blur-xs animate-fade-in" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[90vw] max-w-[360px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-line-hover bg-panel shadow-2xl">
            <div className="h-1 w-full bg-rose-500/90" />
            <div className="p-5 space-y-4">
              <div className="flex flex-col items-center text-center space-y-2.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-500/40 bg-rose-500/15 text-rose-400">
                  <Trash2 className="h-5 w-5" />
                </div>
                <Dialog.Title className="font-headline text-base font-semibold text-white">
                  {t("confirm.delete_sub_title")}
                </Dialog.Title>
                {pendingDeleteSub && (
                  <div className="inline-flex flex-wrap items-center justify-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-1.5 font-mono text-xs">
                    <span className="font-semibold text-white">{pendingDeleteSub.name}</span>
                    <span className="text-slate-500">·</span>
                    <span className="text-accent-fg">
                      {pendingDeleteSub.leds
                        ? pendingDeleteSub.leds.driver === "candle"
                          ? `CAN ${pendingDeleteSub.leds.canId ?? 30}`
                          : `PWM ${pendingDeleteSub.leds.pwmPort ?? 0}`
                        : isPwmMotorVendor(pendingDeleteSub.motor?.vendor)
                          ? `PWM ${pendingDeleteSub.motor?.pwmPort ?? 0}`
                          : `CAN ${pendingDeleteSub.motor?.canId ?? 0}`}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="capitalize text-slate-300">{pendingDeleteSub.type}</span>
                    <span className="text-slate-500">·</span>
                    <span className="text-slate-400">
                      {pendingDeleteSub.leds
                        ? pendingDeleteSub.leds.driver
                        : getMotorVendorMeta(pendingDeleteSub.motor?.vendor).shortLabel}
                    </span>
                  </div>
                )}
                <Dialog.Description className="text-xs leading-relaxed text-slate-300">
                  {t("confirm.delete_sub_desc")}
                </Dialog.Description>
                <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <kbd className="rounded border border-line-hover bg-surface px-1.5 py-0.5 font-mono text-[10px] text-accent-fg">
                    Ctrl+Z
                  </kbd>
                  <span>{t("confirm.undo_hint")}</span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  autoFocus
                  className="w-full justify-between px-3"
                  onClick={() => setPendingDeleteSub(null)}
                >
                  <span>{t("confirm.cancel")}</span>
                  <kbd className="rounded border border-line-strong bg-void px-1 py-0.5 font-mono text-[10px] text-slate-400">
                    Esc
                  </kbd>
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    if (!pendingDeleteSub) return;
                    removeSubsystem(pendingDeleteSub.id);
                    setPendingDeleteSub(null);
                    showToast(t("toast.deleted"), "ok", true);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("confirm.delete")}
                </Button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-void/80 backdrop-blur-xs animate-fade-in" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line-hover bg-panel p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <Dialog.Title className="font-headline text-base font-semibold text-white">
                  {t("shortcuts.title")}
                </Dialog.Title>
                <Dialog.Description className="mt-0.5 text-xs text-slate-400">
                  {t("shortcuts.desc")}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-elevated hover:text-white cursor-pointer"
                  aria-label={tr("Fechar", "Close")}
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
            <ul className="space-y-2">
              {SHORTCUT_GUIDE.map((item) => (
                <li
                  key={item.labelKey}
                  className="flex items-center justify-between gap-3 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs"
                >
                  <span className="text-slate-200">{t(item.labelKey)}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-accent-border/60 bg-void px-1.5 py-0.5 font-mono text-[11px] text-accent-fg"
                      >
                        {k}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Toaster
        position="bottom-right"
        theme="dark"
        toastOptions={{
          classNames: {
            toast: "!bg-surface !border-accent-border !text-white !text-[13px] !shadow-2xl",
            error: "!bg-rose-950/90 !border-rose-700/70 !text-rose-200",
            actionButton:
              "!rounded !border !border-accent-border !bg-accent !font-mono !text-xs !font-semibold !text-accent-fg hover:!text-white",
          },
        }}
      />
    </div>
  );
}
