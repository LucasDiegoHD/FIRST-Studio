"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Crosshair,
  Eraser,
  Flag,
  FolderSearch,
  Grid3X3,
  Layers,
  Link2,
  Magnet,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  Sliders,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  Wand2,
  Zap,
  ZoomIn,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useProject } from "@/context/project-context";
import {
  detectTrajectoryCollisions,
  getFieldSnapEdges,
  snapWaypointToFieldEdges,
  type BumperMagnetSnapResult,
} from "@/lib/arena/magnet";
import {
  clamp,
  getActiveZoneShape,
  getRebuilt2026Landmarks,
  round2,
} from "@/lib/arena/rebuilt-2026";
import {
  appendWaypoint,
  buildRobotSimConfig,
  createDefaultPathDoc,
  degToRad,
  findClosestRelativePos,
  generatePathTrajectory,
  moveWaypointAnchor,
  moveWaypointControl,
  radToDeg,
  removeWaypoint,
  reversePathDoc,
  samplePathAtRelativePos,
  samplePathSuperRequestAtTime,
  sampleTrajectoryAtTime,
  simulateAutoRoutine,
  syncLinkedWaypoints,
  velocityToHeatColor,
} from "@/lib/autonomous/pathplanner-engine";
import {
  parseChoreoTrajSamples,
  parseFullPathPlannerAutoJson,
  parseFullPathPlannerPathJson,
  parsePathPlannerPathJson,
  stripAutoExtension,
} from "@/lib/autonomous/pathplanner-parser";
import { REBUILT_AUTO_TEMPLATES, type AutoTemplateDef } from "@/lib/autonomous/templates";
import { computeNavgridMatrix, resolveEffectiveNamedCommands } from "@/lib/generator/autonomous";
import {
  ensureReadWritePermission,
  loadDirectoryHandle,
  scanLocalAutoFiles,
} from "@/lib/local-folder";
import {
  createDefaultAutonomousConfig,
  isMotorSubsystem,
  type AutoNamedCommand,
  type AutonomousConfig,
  type AutoRoutine,
  type AutoRoutineSource,
  type AutoStep,
  type PathConstraintZone,
  type PathEventMarker,
  type PathPlannerPathDoc,
  type PathPoint2d,
  type PathPointTowardsZone,
} from "@/lib/schema/ciprix-project";
import {
  applyTutorialAutoExample,
  buildTutorialAutoPreview,
  hasAnyUserAutonomous,
} from "@/lib/tutorial/steps";
import { CodeViewer } from "./code-viewer";
import { RebuiltFieldBackdrop } from "./rebuilt-field-svg";

type VisualizerView = "paths" | "routines" | "navgrid" | "config";

type DragHandle =
  | { kind: "anchor"; index: number }
  | { kind: "prevControl"; index: number }
  | { kind: "nextControl"; index: number }
  | { kind: "startRotHeading" }
  | { kind: "endRotHeading" }
  | { kind: "rotTargetPos"; id: string }
  | { kind: "rotTargetHeading"; id: string }
  | { kind: "pointTowardsTarget"; id: string }
  | { kind: "pointTowardsStart"; id: string }
  | { kind: "pointTowardsEnd"; id: string }
  | { kind: "eventMarker"; id: string }
  | { kind: "eventMarkerEnd"; id: string }
  | { kind: "routineAimTarget" };

function collectCommandsFromSteps(steps: AutoStep[] | undefined): string[] {
  if (!steps) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of steps) {
    if (s.kind === "named") {
      const name = s.commandName.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
  }
  return out;
}

interface TreeSectionProps {
  title: string;
  count?: number;
  open: boolean;
  onToggle: () => void;
  action?: React.ReactNode;
  children: React.ReactNode;
}

function TreeSection({ title, count, open, onToggle, action, children }: TreeSectionProps) {
  return (
    <div className="rounded-xl border border-[#22304a] bg-[#0f1624] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#131d31]/80 border-b border-[#22304a]/70">
        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-2 text-left text-xs font-semibold text-white cursor-pointer flex-1 min-w-0"
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          )}
          <span className="truncate">{title}</span>
          {count !== undefined && (
            <span className="rounded bg-[#0b111c] px-1.5 py-0.5 font-mono text-[10px] text-slate-300 border border-[#22304a]">
              {count}
            </span>
          )}
        </button>
        {action}
      </div>
      {open && <div className="p-3 space-y-2.5">{children}</div>}
    </div>
  );
}

export function AutonomousTab({
  autoPlaySignal = 0,
  tutorialPreview = false,
}: {
  autoPlaySignal?: number;
  tutorialPreview?: boolean;
}) {
  const { project, generatedFiles, issues, updateProject, setActiveTab, locale, tr } = useProject();
  const fieldL = project.project.fieldLengthMeters;
  const fieldW = project.project.fieldWidthMeters;

  const [view, setView] = useState<VisualizerView>("paths");
  const [selectedPathId, setSelectedPathId] = useState<string | null>(null);
  const [selectedRoutineId, setSelectedRoutineId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);

  // PathPlanner painter & editor toggles
  const [simAlliance, setSimAlliance] = useState<"Blue" | "Red">(
    project.project.defaultAlliance,
  );
  const [showVelocity, setShowVelocity] = useState(true);
  const [showModules, setShowModules] = useState(true);
  const [showRadius, setShowRadius] = useState(false);
  const [showNavgridOverlay, setShowNavgridOverlay] = useState(false);
  const [showZonesOverlay, setShowZonesOverlay] = useState(true);
  const [paintNavgridMode, setPaintNavgridMode] = useState<"block" | "clear">("block");
  const [paintingNavgrid, setPaintingNavgrid] = useState<"block" | "clear" | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [magnetSnapEnabled, setMagnetSnapEnabled] = useState(true);
  const [activeMagnetSnap, setActiveMagnetSnap] = useState<BumperMagnetSnapResult | null>(null);
  const [addPointMode, setAddPointMode] = useState(false);
  const [pickRoutineAimMode, setPickRoutineAimMode] = useState(false);

  // Path tree accordion state
  const [openWpTree, setOpenWpTree] = useState(true);
  const [openRotTree, setOpenRotTree] = useState(true);
  const [openPointTowardsTree, setOpenPointTowardsTree] = useState(true);
  const [openConstraintTree, setOpenConstraintTree] = useState(true);
  const [selectedConstraintId, setSelectedConstraintId] = useState<string | null>(null);
  // null = full-field view; otherwise a zoomed SVG viewBox in field-SVG units.
  const [zoomBox, setZoomBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const panRef = useRef<{ clientX: number; clientY: number; box: { x: number; y: number; w: number; h: number } } | null>(null);
  const [openMarkerTree, setOpenMarkerTree] = useState(true);
  const [openLimitsTree, setOpenLimitsTree] = useState(false);

  // Selected items on canvas
  const [selectedWpIdx, setSelectedWpIdx] = useState<number>(0);
  const [selectedRotId, setSelectedRotId] = useState<string | null>(null);
  const [selectedPointTowardsId, setSelectedPointTowardsId] = useState<string | null>(null);
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragHandle | null>(null);

  // Seekbar playback state
  const [simPlaying, setSimPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2>(1);
  const [simTimeSec, setSimTimeSec] = useState(0);

  // Folder scan & file import state
  const [scanStatus, setScanStatus] = useState<{ text: string; tone: "ok" | "err" } | null>(null);
  const [scanning, setScanning] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const hasUserAuto = hasAnyUserAutonomous(project);
  const isTutorialDemo = Boolean(tutorialPreview && !hasUserAuto);
  const auto: AutonomousConfig = useMemo(
    () =>
      isTutorialDemo
        ? buildTutorialAutoPreview(project)
        : (project.autonomous ?? createDefaultAutonomousConfig()),
    [isTutorialDemo, project],
  );
  const paths = useMemo(() => auto.paths ?? [], [auto.paths]);
  const linkedNames = useMemo(
    () =>
      Array.from(
        new Set(paths.flatMap((p) => p.waypoints.map((w) => w.linkedName).filter((n): n is string => !!n))),
      ).sort(),
    [paths],
  );
  const userZones = useMemo(() => project.zones ?? [], [project.zones]);
  const dtEnabled = Boolean(project.drivetrain?.enabled);
  const isHolonomicDt = project.drivetrain?.type !== "differential";
  const superRequests = project.superstructure.requests;
  const landmarks = useMemo(() => getRebuilt2026Landmarks(fieldL, fieldW), [fieldL, fieldW]);
  const fieldSnapEdges = useMemo(
    () => getFieldSnapEdges(fieldL, fieldW, userZones),
    [fieldL, fieldW, userZones],
  );

  const requestColorMap = useMemo(() => {
    const palette = ["#34d399", "#38bdf8", "#c084fc", "#f472b6", "#fb923c", "#facc15"];
    const motorSubs = project.subsystems.filter(isMotorSubsystem);
    const bindingByReq = new Map(
      project.superstructure.bindings.map((b) => [b.request, b.entryState]),
    );
    const out = new Map<string, string>();
    for (const req of project.superstructure.requests) {
      const entryState = bindingByReq.get(req);
      const actions = entryState ? (project.superstructure.stateActions[entryState] ?? {}) : {};
      const activeIdx = motorSubs.findIndex(
        (sub) => actions[sub.id] && actions[sub.id] !== sub.fsm.initialRequest,
      );
      out.set(req, activeIdx >= 0 ? palette[activeIdx % palette.length] : "#facc15");
    }
    return out;
  }, [project.subsystems, project.superstructure]);

  const activePath =
    paths.find((p) => p.id === selectedPathId) ?? paths[0] ?? null;

  const activeRoutine =
    auto.routines.find((r) => r.id === selectedRoutineId) ??
    auto.routines.find((r) => r.id === auto.defaultAutoId) ??
    auto.routines[0] ??
    null;

  const activeSteps = useMemo(() => activeRoutine?.steps ?? [], [activeRoutine]);

  // Simulate current PathPlanner path
  const activeSimConfig = useMemo(
    () => buildRobotSimConfig(project, activePath ?? undefined),
    [project, activePath],
  );
  const pathTrajectory = useMemo(
    () => (activePath ? generatePathTrajectory(activePath, activeSimConfig) : null),
    [activePath, activeSimConfig],
  );

  // Simulate current Multi-Path Auto Routine
  const autoSimulation = useMemo(
    () => simulateAutoRoutine(activeRoutine, paths, project, fieldL, fieldW),
    [activeRoutine, paths, project, fieldL, fieldW],
  );

  const activeTotalTimeSec =
    view === "paths"
      ? (pathTrajectory?.totalTimeSec ?? 0)
      : autoSimulation.totalTimeSec;

  const handledAutoPlayRef = useRef(0);
  useEffect(() => {
    if (autoPlaySignal <= 0 || handledAutoPlayRef.current === autoPlaySignal) return;
    handledAutoPlayRef.current = autoPlaySignal;

    if (isTutorialDemo) {
      setView("routines");
      setSimTimeSec(0);
      setSimPlaying(true);
      return;
    }

    if (autoSimulation.totalTimeSec > 0.05) {
      setView((curr) =>
        curr === "config" || (curr === "paths" && (pathTrajectory?.totalTimeSec ?? 0) <= 0.05)
          ? "routines"
          : curr,
      );
      setSimTimeSec(0);
      setSimPlaying(true);
    } else if ((pathTrajectory?.totalTimeSec ?? 0) > 0.05) {
      setView("paths");
      setSimTimeSec(0);
      setSimPlaying(true);
    }
  }, [autoPlaySignal, isTutorialDemo, autoSimulation.totalTimeSec, pathTrajectory?.totalTimeSec]);

  const prevDemoRef = useRef(isTutorialDemo);
  useEffect(() => {
    if (prevDemoRef.current && !isTutorialDemo && !hasUserAuto) {
      setSimPlaying(false);
      setSimTimeSec(0);
    }
    prevDemoRef.current = isTutorialDemo;
  }, [isTutorialDemo, hasUserAuto]);

  const clampedSimTime =
    activeTotalTimeSec > 0 ? clamp(simTimeSec, 0, activeTotalTimeSec) : 0;

  // 60 FPS PreviewSeekbar animation loop
  useEffect(() => {
    if (!simPlaying || activeTotalTimeSec <= 0.05) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000)) * playbackSpeed;
      lastTs = now;
      setSimTimeSec((prev) => {
        const next = prev + dt;
        if (next >= activeTotalTimeSec) {
          return 0; // loop continuously like PathPlanner PreviewSeekbar.repeat()
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [simPlaying, activeTotalTimeSec, playbackSpeed]);

  // Sample robot state at current seekbar time
  const sampledPathState = useMemo(() => {
    if (!pathTrajectory) return null;
    return sampleTrajectoryAtTime(pathTrajectory, clampedSimTime);
  }, [pathTrajectory, clampedSimTime]);

  const sampledAuto = useMemo(
    () => autoSimulation.sampleAt(clampedSimTime),
    [autoSimulation, clampedSimTime],
  );

  const currentRobotState = view === "paths" ? sampledPathState : sampledAuto.state;
  const activeSuperRequest = useMemo(() => {
    if (view === "routines") return sampledAuto.activeRequest;
    return samplePathSuperRequestAtTime(activePath, pathTrajectory, project, clampedSimTime);
  }, [view, sampledAuto.activeRequest, activePath, pathTrajectory, project, clampedSimTime]);

  const trajectoryCollisions = useMemo(() => {
    if (view === "paths") {
      return detectTrajectoryCollisions(
        pathTrajectory?.states ?? [],
        userZones,
        fieldL,
        fieldW,
      );
    }
    if (view === "routines") {
      const allStates = autoSimulation.segments.flatMap((s) => s.trajectory?.states ?? []);
      return detectTrajectoryCollisions(allStates, userZones, fieldL, fieldW);
    }
    return [];
  }, [view, pathTrajectory, autoSimulation.segments, userZones, fieldL, fieldW]);

  const activeMarkerCommand = useMemo(() => {
    if (view === "routines") return sampledAuto.activeCommand;
    if (!pathTrajectory || !sampledPathState) return null;
    const hit = pathTrajectory.markerEvents.find((ev) =>
      ev.endTimeSec !== undefined && ev.endTimeSec > ev.timeSec + 0.05
        ? sampledPathState.timeSec >= ev.timeSec && sampledPathState.timeSec <= ev.endTimeSec
        : Math.abs(ev.timeSec - sampledPathState.timeSec) <= 0.35,
    );
    if (!hit) return null;
    return hit.request && hit.request !== hit.commandName
      ? `${hit.commandName} → ${hit.request}`
      : hit.commandName;
  }, [view, sampledAuto.activeCommand, pathTrajectory, sampledPathState]);

  const autoGeneratedFiles = useMemo(
    () =>
      generatedFiles.filter(
        (f) =>
          f.path.endsWith("/auto/AutonomousSetup.java") ||
          f.path === "src/main/deploy/pathplanner/settings.json" ||
          f.path === "src/main/deploy/pathplanner/navgrid.json" ||
          f.path.startsWith("src/main/deploy/pathplanner/autos/") ||
          f.path.startsWith("src/main/deploy/pathplanner/paths/"),
      ),
    [generatedFiles],
  );

  const navgridMatrix = useMemo(() => computeNavgridMatrix(project), [project]);

  const navgridStats = useMemo(() => {
    let blockedCount = 0;
    for (const row of navgridMatrix.grid) {
      for (const cell of row) {
        if (cell) blockedCount += 1;
      }
    }
    const navCfg = auto.navgrid;
    return {
      blockedCount,
      totalCells: navgridMatrix.cols * navgridMatrix.rows,
      manualEdits: (navCfg?.blockedCells?.length ?? 0) + (navCfg?.clearedCells?.length ?? 0),
    };
  }, [navgridMatrix, auto.navgrid]);

  const navgridGridPathD = useMemo(() => {
    const s = navgridMatrix.nodeSizeMeters;
    const parts: string[] = [];
    for (let x = s; x < fieldL; x += s) {
      const rx = round2(x);
      parts.push(`M${rx} 0V${fieldW}`);
    }
    for (let y = s; y < fieldW; y += s) {
      const ry = round2(fieldW - y);
      parts.push(`M0 ${ry}H${fieldL}`);
    }
    return parts.join("");
  }, [navgridMatrix.nodeSizeMeters, fieldL, fieldW]);

  const navgridBlockedRects = useMemo(() => {
    const s = navgridMatrix.nodeSizeMeters;
    const rects: { key: string; x: number; y: number; w: number; h: number }[] = [];
    for (let r = 0; r < navgridMatrix.rows; r += 1) {
      const row = navgridMatrix.grid[r];
      const yMin = r * s;
      const yMax = Math.min(fieldW, (r + 1) * s);
      const h = yMax - yMin;
      const svgY = simAlliance === "Red" ? yMin : fieldW - yMax;
      let colStart: number | null = null;
      for (let c = 0; c <= navgridMatrix.cols; c += 1) {
        const blocked = c < navgridMatrix.cols ? row[c] : false;
        if (blocked && colStart === null) {
          colStart = c;
        } else if (!blocked && colStart !== null) {
          const xMin = colStart * s;
          const xMax = Math.min(fieldL, c * s);
          const w = xMax - xMin;
          const svgX = simAlliance === "Red" ? fieldL - xMax : xMin;
          rects.push({ key: `ng-${r}-${colStart}`, x: svgX, y: svgY, w, h });
          colStart = null;
        }
      }
    }
    return rects;
  }, [navgridMatrix, fieldL, fieldW, simAlliance]);

  const activeViewerFile =
    autoGeneratedFiles.find((f) => f.path === selectedFilePath) ?? autoGeneratedFiles[0] ?? null;

  const effectiveNamedCommands = useMemo(() => resolveEffectiveNamedCommands(auto), [auto]);
  const mappedByName = useMemo(
    () => new Map(effectiveNamedCommands.map((c) => [c.name.trim(), c])),
    [effectiveNamedCommands],
  );

  const unmappedDiscovered = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const r of auto.routines) {
      for (const cmd of r.discoveredNamedCommands ?? []) {
        if (!mappedByName.has(cmd) && !seen.has(cmd)) {
          seen.add(cmd);
          out.push(cmd);
        }
      }
    }
    for (const p of paths) {
      for (const em of p.eventMarkers) {
        if (!em.request && !mappedByName.has(em.commandName) && !seen.has(em.commandName)) {
          seen.add(em.commandName);
          out.push(em.commandName);
        }
      }
    }
    return out;
  }, [auto.routines, paths, mappedByName]);

  const tabIssues = useMemo(() => {
    const autoIssues = issues.filter((i) => i.tab === "autonomous");
    let routines = 0;
    let commands = 0;
    let pid = 0;
    for (const iss of autoIssues) {
      const p = iss.path ?? "";
      if (p.includes(".namedCommands.")) commands += 1;
      else if (p.includes(".routines.")) routines += 1;
      else pid += 1;
    }
    return { routines, commands, pid };
  }, [issues]);

  const patchAuto = useCallback(
    (updater: (prev: AutonomousConfig) => AutonomousConfig) => {
      updateProject((prev) => ({
        ...prev,
        autonomous: updater(prev.autonomous ?? createDefaultAutonomousConfig()),
      }));
    },
    [updateProject],
  );

  const updateActivePath = useCallback(
    (updater: (prev: PathPlannerPathDoc) => PathPlannerPathDoc) => {
      if (!activePath) return;
      updateProject((prev) => {
        const base = isTutorialDemo
          ? buildTutorialAutoPreview(prev)
          : (prev.autonomous ?? createDefaultAutonomousConfig());
        const basePaths = base.paths ?? [];
        const target = basePaths.find((p) => p.id === activePath.id);
        if (!target) return prev;
        const next = updater(target);
        const replaced = basePaths.map((p) => (p.id === next.id ? next : p));
        return {
          ...prev,
          autonomous: {
            ...base,
            paths: syncLinkedWaypoints(replaced, next, fieldL, fieldW),
          },
        };
      });
    },
    [activePath, isTutorialDemo, updateProject, fieldL, fieldW],
  );

  const updateActivePathAndCommands = useCallback(
    (
      updater: (
        prevPath: PathPlannerPathDoc,
        prevCommands: AutoNamedCommand[],
      ) => { path: PathPlannerPathDoc; namedCommands: AutoNamedCommand[] },
    ) => {
      if (!activePath) return;
      updateProject((prev) => {
        const base = isTutorialDemo
          ? buildTutorialAutoPreview(prev)
          : (prev.autonomous ?? createDefaultAutonomousConfig());
        const targetPath = (base.paths ?? []).find((p) => p.id === activePath.id);
        if (!targetPath) return prev;
        const result = updater(targetPath, base.namedCommands);
        return {
          ...prev,
          autonomous: {
            ...base,
            paths: (base.paths ?? []).map((p) => (p.id === activePath.id ? result.path : p)),
            namedCommands: result.namedCommands,
          },
        };
      });
    },
    [activePath, isTutorialDemo, updateProject],
  );

  const uniquePathName = useCallback(
    (base: string, existingPaths: PathPlannerPathDoc[]) => {
      const used = new Set(existingPaths.map((p) => p.name));
      if (!used.has(base)) return base;
      let idx = 2;
      while (used.has(`${base}_${idx}`)) idx += 1;
      return `${base}_${idx}`;
    },
    [],
  );

  const createNewPath = () => {
    const id = `path-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const name = uniquePathName(`Trajeto_${paths.length + 1}`, paths);
    const tpl = createDefaultPathDoc(name, fieldL, fieldW);
    const created: PathPlannerPathDoc = { ...tpl, id };
    patchAuto((prev) => ({
      ...prev,
      enabled: true,
      paths: [...(prev.paths ?? []), created],
    }));
    setSelectedPathId(id);
    setSelectedWpIdx(0);
    setSimTimeSec(0);
    setSimPlaying(false);
    setView("paths");
  };

  const duplicateActivePath = () => {
    if (!activePath) return;
    const id = `path-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const name = uniquePathName(`${activePath.name}_Copy`, paths);
    const copy: PathPlannerPathDoc = {
      ...JSON.parse(JSON.stringify(activePath)),
      id,
      name,
    };
    patchAuto((prev) => ({
      ...prev,
      paths: [...(prev.paths ?? []), copy],
    }));
    setSelectedPathId(id);
  };

  const deleteActivePath = () => {
    if (!activePath) return;
    const nextList = paths.filter((p) => p.id !== activePath.id);
    patchAuto((prev) => ({
      ...prev,
      paths: (prev.paths ?? []).filter((p) => p.id !== activePath.id),
    }));
    setSelectedPathId(nextList[0]?.id ?? null);
  };

  const addNamedCommand = (cmdName = "", targetReq?: string) => {
    const clean = cmdName.trim() || `Cmd_${auto.namedCommands.length + 1}`;
    if (cmdName.trim() && mappedByName.has(clean)) return;
    const nextCmd: AutoNamedCommand = {
      id: `nc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: clean,
      request: targetReq ?? superRequests[0] ?? "STOP",
      waitForGoal: false,
      timeoutSec: 3.0,
    };
    patchAuto((prev) => ({
      ...prev,
      enabled: true,
      namedCommands: [...prev.namedCommands, nextCmd],
    }));
  };

  const generateCommandsFromSuperStructure = () => {
    const existingReqs = new Set(auto.namedCommands.map((c) => c.request));
    const additions: AutoNamedCommand[] = [];
    for (const req of superRequests) {
      if (!existingReqs.has(req)) {
        additions.push({
          id: `nc-${req.toLowerCase()}-${Date.now().toString(36)}`,
          name: req,
          request: req,
          waitForGoal: false,
          timeoutSec: 2.5,
        });
      }
    }
    if (additions.length === 0) return;
    patchAuto((prev) => ({
      ...prev,
      enabled: true,
      namedCommands: [...prev.namedCommands, ...additions],
    }));
  };

  const applyTemplate = (tpl: AutoTemplateDef, switchTo?: VisualizerView) => {
    const built = tpl.build(fieldL, fieldW, superRequests);
    const id = `auto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`;
    const usedNames = new Set(auto.routines.map((r) => r.fileName));
    let fileName = built.routine.fileName;
    if (usedNames.has(fileName)) {
      let n = 2;
      while (usedNames.has(`${fileName}_${n}`)) n += 1;
      fileName = `${fileName}_${n}`;
    }

    let firstAddedPathId: string | null = null;
    patchAuto((prev) => {
      const existingCmds = new Set(prev.namedCommands.map((c) => c.name.trim()));
      const newCmds: AutoNamedCommand[] = built.namedCommands
        .filter((nc) => !existingCmds.has(nc.name))
        .map((nc, idx) => ({
          ...nc,
          id: `nc-tpl-${Date.now().toString(36)}-${idx}`,
        }));

      const existingPathNames = new Set((prev.paths ?? []).map((p) => p.name));
      const addedPaths: PathPlannerPathDoc[] = built.paths
        .filter((bp) => !existingPathNames.has(bp.name))
        .map((bp, idx) => {
          const pid = `path-tpl-${Date.now().toString(36)}-${idx}`;
          if (!firstAddedPathId) firstAddedPathId = pid;
          return { ...bp, id: pid };
        });

      const nextRoutine: AutoRoutine = {
        ...built.routine,
        id,
        fileName,
        missingFile: false,
      };
      return {
        ...prev,
        enabled: true,
        paths: [...(prev.paths ?? []), ...addedPaths],
        routines: [...prev.routines, nextRoutine],
        defaultAutoId: prev.defaultAutoId ?? id,
        namedCommands: [...prev.namedCommands, ...newCmds],
      };
    });

    setSelectedRoutineId(id);
    if (firstAddedPathId) {
      setSelectedPathId(firstAddedPathId);
    } else if (built.paths[0]) {
      const match = paths.find((p) => p.name === built.paths[0].name);
      if (match) setSelectedPathId(match.id);
    }
    setSimTimeSec(0);
    setSimPlaying(true);
    if (switchTo) setView(switchTo);
  };

  const addRoutine = () => {
    const idx = auto.routines.length + 1;
    const id = `auto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`;
    const fileName = `AutoRoutine_${idx}`;
    const refPath = activePath ?? paths[0];
    const nextRoutine: AutoRoutine = {
      id,
      name: fileName,
      fileName,
      source: "pathplanner",
      steps: refPath
        ? [
            {
              id: `step-${Date.now().toString(36)}`,
              kind: "path",
              pathName: refPath.name,
              durationSec: 2.2,
              startX: refPath.waypoints[0].anchor.x,
              startY: refPath.waypoints[0].anchor.y,
              endX: refPath.waypoints[refPath.waypoints.length - 1].anchor.x,
              endY: refPath.waypoints[refPath.waypoints.length - 1].anchor.y,
            },
          ]
        : [
            {
              id: `step-${Date.now().toString(36)}`,
              kind: "path",
              pathName: `Segment_${idx}`,
              durationSec: 2.2,
              startX: round2(landmarks.blueAllianceLineX - 0.5),
              startY: round2(fieldW * 0.5),
              endX: round2(landmarks.blueAllianceLineX + 1.8),
              endY: round2(fieldW * 0.5),
            },
          ],
      missingFile: false,
    };
    patchAuto((prev) => ({
      ...prev,
      enabled: true,
      routines: [...prev.routines, nextRoutine],
      defaultAutoId: prev.defaultAutoId ?? id,
    }));
    setSelectedRoutineId(id);
  };

  const updateRoutineSteps = (routineId: string, updater: (prev: AutoStep[]) => AutoStep[]) => {
    patchAuto((prev) => ({
      ...prev,
      routines: prev.routines.map((r) => {
        if (r.id !== routineId) return r;
        const nextSteps = updater(r.steps ?? []);
        return {
          ...r,
          steps: nextSteps,
          discoveredNamedCommands: collectCommandsFromSteps(nextSteps),
        };
      }),
    }));
  };

  const handleScanLocalFolder = async () => {
    setScanning(true);
    setScanStatus(null);
    try {
      const handle = await loadDirectoryHandle();
      if (!handle) {
        setScanStatus({
          tone: "err",
          text:
            locale === "pt"
              ? "Nenhuma pasta local conectada. Conecte em Exportar ou importe .path/.auto/.traj."
              : "No connected local folder. Connect one in Export or import .path/.auto/.traj.",
        });
        return;
      }
      const ok = await ensureReadWritePermission(handle, true);
      if (!ok) {
        setScanStatus({
          tone: "err",
          text: tr("Permissão negada para ler a pasta conectada.", "Permission denied to read the connected folder."),
        });
        return;
      }

      const scanned = await scanLocalAutoFiles(handle);
      patchAuto((prev) => {
        const scannedAutoMap = new Map(scanned.autos.map((a) => [a.fileName, a.namedCommands]));
        const scannedChoreoMap = new Map(scanned.choreos.map((c) => [c.fileName, c.previewSamples]));

        const updatedExisting: AutoRoutine[] = prev.routines.map((r) => {
          const base = stripAutoExtension(r.fileName);
          if (r.source === "pathplanner") {
            const found = scannedAutoMap.get(base);
            if (found !== undefined) {
              return { ...r, missingFile: false, discoveredNamedCommands: found };
            }
            return { ...r, missingFile: true };
          }
          const samples = scannedChoreoMap.get(base);
          if (samples) {
            return { ...r, missingFile: false, previewSamples: samples };
          }
          return { ...r, missingFile: true };
        });

        const existingKeys = new Set(
          updatedExisting.map((r) => `${r.source}:${stripAutoExtension(r.fileName)}`),
        );
        const addedRoutines: AutoRoutine[] = [];
        for (const a of scanned.autos) {
          if (!existingKeys.has(`pathplanner:${a.fileName}`)) {
            addedRoutines.push({
              id: `auto-${Date.now().toString(36)}-${addedRoutines.length}`,
              name: a.fileName,
              fileName: a.fileName,
              source: "pathplanner",
              discoveredNamedCommands: a.namedCommands,
              missingFile: false,
            });
          }
        }
        for (const c of scanned.choreos) {
          if (!existingKeys.has(`choreo:${c.fileName}`)) {
            addedRoutines.push({
              id: `choreo-${Date.now().toString(36)}-${addedRoutines.length}`,
              name: c.fileName,
              fileName: c.fileName,
              source: "choreo",
              missingFile: false,
              previewSamples: c.previewSamples,
            });
          }
        }

        const routines = [...updatedExisting, ...addedRoutines];
        return {
          ...prev,
          enabled: true,
          routines,
          defaultAutoId: prev.defaultAutoId ?? routines[0]?.id,
        };
      });

      setScanStatus({
        tone: "ok",
        text: `${scanned.autos.length} .auto + ${scanned.choreos.length} Choreo (${scanned.allNamedCommands.length} NamedCommands).`,
      });
    } catch {
      setScanStatus({ tone: "err", text: tr("Falha ao ler pasta pathplanner/choreo.", "Failed to read the pathplanner/choreo folder.") });
    } finally {
      setScanning(false);
    }
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (fileList.length === 0) return;

    const pathCmds = new Map<string, string[]>();
    const importedPaths: PathPlannerPathDoc[] = [];
    const parsedAutos: {
      baseName: string;
      namedCommands: string[];
      pathNames: string[];
      steps: AutoStep[];
    }[] = [];
    const parsedChoreos: { name: string; samples: ReturnType<typeof parseChoreoTrajSamples> }[] = [];

    for (const file of fileList) {
      const lower = file.name.toLowerCase();
      const base = stripAutoExtension(file.name);
      const txt = await file.text();
      if (lower.endsWith(".traj")) {
        parsedChoreos.push({ name: base, samples: parseChoreoTrajSamples(txt) });
        continue;
      }
      if (lower.endsWith(".path")) {
        pathCmds.set(base, parsePathPlannerPathJson(txt).namedCommands);
        const fullPath = parseFullPathPlannerPathJson(txt, base);
        if (fullPath) importedPaths.push(fullPath);
      } else if (lower.endsWith(".auto")) {
        parsedAutos.push({ baseName: base, ...parseFullPathPlannerAutoJson(txt) });
      }
    }

    patchAuto((prev) => {
      const existingRoutines = new Set(prev.routines.map((r) => `${r.source}:${r.fileName}`));
      const existingPaths = new Set((prev.paths ?? []).map((p) => p.name));
      const newPaths = importedPaths.filter((p) => !existingPaths.has(p.name));

      const additions: AutoRoutine[] = [];
      for (const a of parsedAutos) {
        const merged = new Set(a.namedCommands);
        for (const pName of a.pathNames) {
          for (const cmd of pathCmds.get(stripAutoExtension(pName)) ?? []) merged.add(cmd);
        }
        if (!existingRoutines.has(`pathplanner:${a.baseName}`)) {
          additions.push({
            id: `auto-${Date.now().toString(36)}-${additions.length}`,
            name: a.baseName,
            fileName: a.baseName,
            source: "pathplanner",
            steps: a.steps.length > 0 ? a.steps : undefined,
            discoveredNamedCommands: Array.from(merged),
            missingFile: false,
          });
        }
      }
      const choreoByName = new Map(parsedChoreos.map((c) => [c.name, c.samples]));
      for (const c of parsedChoreos) {
        if (!existingRoutines.has(`choreo:${c.name}`)) {
          additions.push({
            id: `choreo-${Date.now().toString(36)}-${additions.length}`,
            name: c.name,
            fileName: c.name,
            source: "choreo",
            missingFile: false,
            previewSamples: c.samples,
          });
        }
      }

      // Re-importing an existing .traj refreshes its preview.
      const refreshed = prev.routines.map((r) => {
        const samples = r.source === "choreo" ? choreoByName.get(r.fileName) : undefined;
        return samples ? { ...r, previewSamples: samples } : r;
      });
      const routines = [...refreshed, ...additions];
      return {
        ...prev,
        enabled: true,
        paths: [...(prev.paths ?? []), ...newPaths],
        routines,
        defaultAutoId: prev.defaultAutoId ?? routines[0]?.id,
      };
    });

    if (importedPaths[0]) {
      setSelectedPathId(importedPaths[0].id);
      setView("paths");
    }

    setScanStatus({
      tone: "ok",
      text: `Importado(s): ${importedPaths.length} .path · ${parsedAutos.length} .auto · ${parsedChoreos.length} .traj.`,
    });
  };

  // Field coordinate conversion & Alliance perspective helpers
  const dispPt = useCallback(
    (pt: PathPoint2d): PathPoint2d =>
      simAlliance === "Red" ? { x: fieldL - pt.x, y: fieldW - pt.y } : pt,
    [simAlliance, fieldL, fieldW],
  );

  const unflipPt = useCallback(
    (pt: PathPoint2d): PathPoint2d =>
      simAlliance === "Red" ? { x: fieldL - pt.x, y: fieldW - pt.y } : pt,
    [simAlliance, fieldL, fieldW],
  );

  const dispAngleRad = useCallback(
    (rad: number): number => (simAlliance === "Red" ? rad + Math.PI : rad),
    [simAlliance],
  );

  const toFieldPoint = useCallback(
    (clientX: number, clientY: number, allowSnap = true): PathPoint2d | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const local = pt.matrixTransform(ctm.inverse());
      const screenFieldX = clamp(local.x, 0.05, fieldL - 0.05);
      const screenFieldY = clamp(fieldW - local.y, 0.05, fieldW - 0.05);
      const bluePt = unflipPt({ x: screenFieldX, y: screenFieldY });
      const snap = (v: number) => (allowSnap && snapEnabled ? Math.round(v / 0.05) * 0.05 : v);
      return {
        x: round2(clamp(snap(bluePt.x), 0.1, fieldL - 0.1)),
        y: round2(clamp(snap(bluePt.y), 0.1, fieldW - 0.1)),
      };
    },
    [fieldL, fieldW, snapEnabled, unflipPt],
  );

  const paintNavgridAtClient = useCallback(
    (clientX: number, clientY: number, mode: "block" | "clear") => {
      const svg = svgRef.current;
      if (!svg) return;
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const local = pt.matrixTransform(ctm.inverse());
      const screenFieldX = clamp(local.x, 0.001, fieldL - 0.001);
      const screenFieldY = clamp(fieldW - local.y, 0.001, fieldW - 0.001);
      const bluePt = unflipPt({ x: screenFieldX, y: screenFieldY });
      const s = navgridMatrix.nodeSizeMeters;
      const col = clamp(Math.floor(bluePt.x / s), 0, navgridMatrix.cols - 1);
      const row = clamp(Math.floor(bluePt.y / s), 0, navgridMatrix.rows - 1);
      const key = `${col},${row}`;
      const baseBlocked = navgridMatrix.baseGrid[row]?.[col] ?? false;

      patchAuto((prev) => {
        const nav = prev.navgrid ?? { blockTrenches: false, blockBumps: false };
        const blocked = new Set(nav.blockedCells ?? []);
        const cleared = new Set(nav.clearedCells ?? []);
        const currentBlocked = blocked.has(key) ? true : cleared.has(key) ? false : baseBlocked;
        const wantBlocked = mode === "block";
        if (currentBlocked === wantBlocked) return prev;

        if (wantBlocked) {
          cleared.delete(key);
          if (!baseBlocked) blocked.add(key);
        } else {
          blocked.delete(key);
          if (baseBlocked) cleared.add(key);
        }

        return {
          ...prev,
          navgrid: {
            blockTrenches: Boolean(nav.blockTrenches),
            blockBumps: Boolean(nav.blockBumps),
            blockedCells: blocked.size > 0 ? Array.from(blocked) : undefined,
            clearedCells: cleared.size > 0 ? Array.from(cleared) : undefined,
          },
        };
      });
    },
    [fieldL, fieldW, unflipPt, navgridMatrix, patchAuto],
  );

  const baseBox = useMemo(
    () => ({ x: -1.1, y: -0.42, w: fieldL + 1.92, h: fieldW + 0.94 }),
    [fieldL, fieldW],
  );

  // Wheel zoom around the cursor; native listener because React's onWheel is passive.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      e.preventDefault();
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      setZoomBox((prev) => {
        const cur = prev ?? baseBox;
        const w = clamp(cur.w * (e.deltaY > 0 ? 1.15 : 1 / 1.15), baseBox.w / 8, baseBox.w);
        if (w >= baseBox.w - 1e-6) return null;
        const f = w / cur.w;
        const h = cur.h * f;
        return {
          x: clamp(p.x - (p.x - cur.x) * f, baseBox.x, baseBox.x + baseBox.w - w),
          y: clamp(p.y - (p.y - cur.y) * f, baseBox.y, baseBox.y + baseBox.h - h),
          w,
          h,
        };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [baseBox, view]); // view: the SVG unmounts on the "config" tab

  /** Middle/right-drag pans the zoomed field. Returns true when the event was a pan. */
  const handlePan = (e: React.MouseEvent<SVGSVGElement>, phase: "down" | "move"): boolean => {
    if (phase === "down") {
      if (e.button !== 1 && e.button !== 2) return false;
      e.preventDefault();
      if (zoomBox) panRef.current = { clientX: e.clientX, clientY: e.clientY, box: zoomBox };
      return true;
    }
    const pan = panRef.current;
    const svg = svgRef.current;
    if (!pan || !svg) return false;
    const k = pan.box.w / Math.max(1, svg.clientWidth);
    setZoomBox({
      ...pan.box,
      x: clamp(pan.box.x - (e.clientX - pan.clientX) * k, baseBox.x, baseBox.x + baseBox.w - pan.box.w),
      y: clamp(pan.box.y - (e.clientY - pan.clientY) * k, baseBox.y, baseBox.y + baseBox.h - pan.box.h),
    });
    return true;
  };

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (handlePan(e, "down")) return;
    if (view === "navgrid") {
      const effectiveMode = e.altKey ? "clear" : paintNavgridMode;
      setPaintingNavgrid(effectiveMode);
      paintNavgridAtClient(e.clientX, e.clientY, effectiveMode);
      return;
    }
    if (view === "routines" && pickRoutineAimMode && activeRoutine && isHolonomicDt) {
      const p = toFieldPoint(e.clientX, e.clientY, true);
      if (p) {
        patchAuto((prev) => ({
          ...prev,
          routines: prev.routines.map((r) =>
            r.id === activeRoutine.id
              ? {
                  ...r,
                  aimTarget: {
                    ...r.aimTarget,
                    enabled: true,
                    x: p.x,
                    y: p.y,
                    label: tr("Ponto no Campo", "Field Point"),
                  },
                }
              : r,
          ),
        }));
      }
      setPickRoutineAimMode(false);
      return;
    }
    if (view !== "paths" || !activePath) return;
    if (addPointMode || e.shiftKey) {
      const p = toFieldPoint(e.clientX, e.clientY, true);
      if (!p) return;
      updateActivePath((prev) => ({
        ...prev,
        waypoints: appendWaypoint(prev.waypoints, p, fieldL, fieldW),
      }));
      setSelectedWpIdx(activePath.waypoints.length);
      if (addPointMode) setAddPointMode(false);
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (handlePan(e, "move")) return;
    if (view === "navgrid" && paintingNavgrid) {
      paintNavgridAtClient(e.clientX, e.clientY, paintingNavgrid);
      return;
    }
    if (!drag) return;
    if (drag.kind === "routineAimTarget" && view === "routines" && activeRoutine && isHolonomicDt) {
      const p = toFieldPoint(e.clientX, e.clientY, true);
      if (!p) return;
      patchAuto((prev) => ({
        ...prev,
        routines: prev.routines.map((r) =>
          r.id === activeRoutine.id && r.aimTarget
            ? { ...r, aimTarget: { ...r.aimTarget, x: p.x, y: p.y } }
            : r,
        ),
      }));
      return;
    }
    if (view !== "paths" || !activePath) return;
    const p = toFieldPoint(
      e.clientX,
      e.clientY,
      drag.kind === "anchor" || drag.kind === "pointTowardsTarget",
    );
    if (!p) return;

    const snapDeg = (rawDeg: number) =>
      snapEnabled ? Math.round(rawDeg / 5) * 5 : Math.round(rawDeg);

    if (drag.kind === "anchor") {
      const isStartWp = drag.index === 0;
      const isEndWp = drag.index === activePath.waypoints.length - 1;
      const currentHeadingRad = activeSimConfig.holonomic
        ? isStartWp
          ? degToRad(activePath.idealStartingState?.rotation ?? 0)
          : isEndWp
            ? degToRad(activePath.goalEndState?.rotation ?? 0)
            : samplePathAtRelativePos(activePath.waypoints, drag.index).headingRad
        : samplePathAtRelativePos(activePath.waypoints, drag.index).headingRad;

      const useMagnet = magnetSnapEnabled && !e.altKey;
      const magnetRes = useMagnet
        ? snapWaypointToFieldEdges({
            anchor: p,
            rotationRad: currentHeadingRad,
            halfL: activeSimConfig.robotLength / 2,
            halfW: activeSimConfig.robotWidth / 2,
            edges: fieldSnapEdges,
          })
        : { snapped: false, anchor: p, rotationRad: currentHeadingRad, angleSnapped: false };

      setActiveMagnetSnap(magnetRes.snapped ? magnetRes : null);
      const nextPt = magnetRes.snapped ? magnetRes.anchor : p;
      const nextRotDeg = Math.round(radToDeg(magnetRes.rotationRad));

      updateActivePath((prev) => ({
        ...prev,
        waypoints: moveWaypointAnchor(prev.waypoints, drag.index, nextPt, fieldL, fieldW),
        ...(magnetRes.snapped &&
        magnetRes.angleSnapped &&
        activeSimConfig.holonomic &&
        isStartWp
          ? {
              idealStartingState: {
                velocity: prev.idealStartingState?.velocity ?? 0,
                rotation: nextRotDeg,
              },
            }
          : {}),
        ...(magnetRes.snapped &&
        magnetRes.angleSnapped &&
        activeSimConfig.holonomic &&
        isEndWp
          ? {
              goalEndState: {
                velocity: prev.goalEndState?.velocity ?? 0,
                rotation: nextRotDeg,
              },
            }
          : {}),
      }));
    } else if (drag.kind === "prevControl" || drag.kind === "nextControl") {
      const side = drag.kind === "prevControl" ? "prev" : "next";
      updateActivePath((prev) => ({
        ...prev,
        waypoints: moveWaypointControl(
          prev.waypoints,
          drag.index,
          side,
          p,
          fieldL,
          fieldW,
          e.altKey,
        ),
      }));
    } else if (drag.kind === "startRotHeading") {
      const anchor = activePath.waypoints[0]?.anchor;
      if (!anchor) return;
      const deg = snapDeg(radToDeg(Math.atan2(p.y - anchor.y, p.x - anchor.x)));
      updateActivePath((prev) => ({
        ...prev,
        idealStartingState: {
          velocity: prev.idealStartingState?.velocity ?? 0,
          rotation: deg,
        },
      }));
    } else if (drag.kind === "endRotHeading") {
      const anchor = activePath.waypoints[activePath.waypoints.length - 1]?.anchor;
      if (!anchor) return;
      const deg = snapDeg(radToDeg(Math.atan2(p.y - anchor.y, p.x - anchor.x)));
      updateActivePath((prev) => ({
        ...prev,
        goalEndState: {
          velocity: prev.goalEndState?.velocity ?? 0,
          rotation: deg,
        },
      }));
    } else if (drag.kind === "rotTargetPos") {
      const relPos = findClosestRelativePos(activePath.waypoints, p);
      updateActivePath((prev) => ({
        ...prev,
        rotationTargets: prev.rotationTargets.map((rt) =>
          rt.id === drag.id ? { ...rt, waypointRelativePos: relPos } : rt,
        ),
      }));
    } else if (drag.kind === "rotTargetHeading") {
      const target = activePath.rotationTargets.find((rt) => rt.id === drag.id);
      if (!target) return;
      const anchor = samplePathAtRelativePos(activePath.waypoints, target.waypointRelativePos);
      const deg = snapDeg(radToDeg(Math.atan2(p.y - anchor.y, p.x - anchor.x)));
      updateActivePath((prev) => ({
        ...prev,
        rotationTargets: prev.rotationTargets.map((rt) =>
          rt.id === drag.id ? { ...rt, rotationDegrees: deg } : rt,
        ),
      }));
    } else if (drag.kind === "pointTowardsTarget") {
      updateActivePath((prev) => ({
        ...prev,
        pointTowardsZones: (prev.pointTowardsZones ?? []).map((z) =>
          z.id === drag.id ? { ...z, fieldPosition: p } : z,
        ),
      }));
    } else if (drag.kind === "pointTowardsStart") {
      const relPos = findClosestRelativePos(activePath.waypoints, p);
      updateActivePath((prev) => ({
        ...prev,
        pointTowardsZones: (prev.pointTowardsZones ?? []).map((z) =>
          z.id === drag.id
            ? { ...z, minWaypointRelativePos: round2(clamp(relPos, 0, Math.max(0, z.maxWaypointRelativePos - 0.05))) }
            : z,
        ),
      }));
    } else if (drag.kind === "pointTowardsEnd") {
      const relPos = findClosestRelativePos(activePath.waypoints, p);
      const maxPos = Math.max(0.2, activePath.waypoints.length - 1);
      updateActivePath((prev) => ({
        ...prev,
        pointTowardsZones: (prev.pointTowardsZones ?? []).map((z) =>
          z.id === drag.id
            ? {
                ...z,
                maxWaypointRelativePos: round2(
                  clamp(relPos, Math.min(maxPos, z.minWaypointRelativePos + 0.05), maxPos),
                ),
              }
            : z,
        ),
      }));
    } else if (drag.kind === "eventMarker") {
      const relPos = findClosestRelativePos(activePath.waypoints, p);
      updateActivePath((prev) => ({
        ...prev,
        eventMarkers: prev.eventMarkers.map((em) =>
          em.id === drag.id
            ? {
                ...em,
                waypointRelativePos: relPos,
                ...(typeof em.endWaypointRelativePos === "number" && em.endWaypointRelativePos < relPos
                  ? { endWaypointRelativePos: relPos }
                  : {}),
              }
            : em,
        ),
      }));
    } else if (drag.kind === "eventMarkerEnd") {
      const relPos = findClosestRelativePos(activePath.waypoints, p);
      updateActivePath((prev) => ({
        ...prev,
        eventMarkers: prev.eventMarkers.map((em) =>
          em.id === drag.id
            ? { ...em, endWaypointRelativePos: round2(Math.max(em.waypointRelativePos, relPos)) }
            : em,
        ),
      }));
    }
  };

  const handleSvgMouseUp = () => {
    panRef.current = null;
    if (drag) setDrag(null);
    if (activeMagnetSnap) setActiveMagnetSnap(null);
    if (paintingNavgrid) setPaintingNavgrid(null);
  };

  const renderAnimatedRobot = () => {
    if (!currentRobotState) return null;
    const posePt = dispPt({ x: currentRobotState.x, y: currentRobotState.y });
    const poseThetaRad = dispAngleRad(currentRobotState.rotationRad);
    const rotDegSvg = (-poseThetaRad * 180) / Math.PI;
    const halfL = activeSimConfig.robotLength / 2;
    const halfW = activeSimConfig.robotWidth / 2;
    const modL = activeSimConfig.wheelBase / 2;
    const modW = activeSimConfig.trackWidth / 2;
    const modOffsets: PathPoint2d[] = [
      { x: modL, y: modW },
      { x: modL, y: -modW },
      { x: -modL, y: modW },
      { x: -modL, y: -modW },
    ];
    const allianceColor = simAlliance === "Blue" ? "#3b82f6" : "#ef4444";

    const currentPathDoc =
      view === "paths"
        ? activePath
        : autoSimulation.segments[sampledAuto.activeSegmentIndex]?.pathDoc;
    const activeAimZone = (currentPathDoc?.pointTowardsZones ?? []).find((z) => {
      const lo = Math.min(z.minWaypointRelativePos, z.maxWaypointRelativePos);
      const hi = Math.max(z.minWaypointRelativePos, z.maxWaypointRelativePos);
      return (
        currentRobotState.waypointRelativePos >= lo - 0.02 &&
        currentRobotState.waypointRelativePos <= hi + 0.02
      );
    });
    const routineAimPt =
      view === "routines" && sampledAuto.aimTargetPoint
        ? dispPt(sampledAuto.aimTargetPoint)
        : null;
    const activeAimPt = routineAimPt ?? (activeAimZone ? dispPt(activeAimZone.fieldPosition) : null);
    const frontX = posePt.x + halfL * Math.cos(poseThetaRad);
    const frontY = posePt.y + halfL * Math.sin(poseThetaRad);

    return (
      <g className="pointer-events-none">
        {activeAimPt && (
          <line
            x1={routineAimPt ? frontX : posePt.x}
            y1={fieldW - (routineAimPt ? frontY : posePt.y)}
            x2={activeAimPt.x}
            y2={fieldW - activeAimPt.y}
            stroke="#22d3ee"
            strokeOpacity={0.8}
            strokeWidth={0.045}
            strokeDasharray="0.16 0.09"
          />
        )}
        {activeMarkerCommand && (
          <g>
            <circle
              cx={posePt.x}
              cy={fieldW - posePt.y}
              r={Math.max(halfL, halfW) * 1.45}
              fill="#fbbf24"
              fillOpacity={0.14}
              stroke="#fbbf24"
              strokeWidth={0.04}
            />
            <rect
              x={clamp(posePt.x - 1.35, 0.1, fieldL - 2.8)}
              y={Math.max(0.1, fieldW - posePt.y - halfW - 0.62)}
              width={2.7}
              height={0.36}
              rx={0.08}
              fill="#0c192c"
              stroke="#fbbf24"
              strokeWidth={0.03}
            />
            <text
              x={clamp(posePt.x, 1.45, fieldL - 1.45)}
              y={Math.max(0.28, fieldW - posePt.y - halfW - 0.44)}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#fde68a"
              fontSize={0.165}
              fontFamily="monospace"
              fontWeight={700}
            >
              ⚡ {activeMarkerCommand}
            </text>
          </g>
        )}

        <g transform={`translate(${posePt.x}, ${fieldW - posePt.y}) rotate(${rotDegSvg})`}>
          {/* Bumper silhouette */}
          <rect
            x={-halfL}
            y={-halfW}
            width={activeSimConfig.robotLength}
            height={activeSimConfig.robotWidth}
            rx={0.08}
            fill="#0f172a"
            fillOpacity={0.92}
            stroke={allianceColor}
            strokeWidth={0.09}
          />
          {/* Inner chassis */}
          <rect
            x={-modL}
            y={-modW}
            width={activeSimConfig.wheelBase}
            height={activeSimConfig.trackWidth}
            rx={0.04}
            fill="#1e293b"
          />
          {/* Front direction chevron */}
          <polygon
            points={`${halfL - 0.08},0 ${halfL - 0.28},-0.12 ${halfL - 0.28},0.12`}
            fill="#f8fafc"
          />
          {/* Swerve module wheels when holonomic */}
          {showModules &&
            activeSimConfig.holonomic &&
            modOffsets.map((m, idx) => {
              const modFieldRad = currentRobotState.moduleAnglesRad[idx] ?? currentRobotState.rotationRad;
              const localModDeg = (-(modFieldRad - currentRobotState.rotationRad) * 180) / Math.PI;
              return (
                <g key={idx} transform={`translate(${m.x}, ${-m.y}) rotate(${localModDeg})`}>
                  <rect
                    x={-0.085}
                    y={-0.04}
                    width={0.17}
                    height={0.08}
                    rx={0.02}
                    fill="#38bdf8"
                    stroke="#0284c7"
                    strokeWidth={0.015}
                  />
                </g>
              );
            })}
          <text
            x={-0.05}
            y={0}
            textAnchor="middle"
            dominantBaseline="central"
            fill="#e2e8f0"
            fontSize={0.16}
            fontFamily="monospace"
            fontWeight={700}
          >
            #{project.project.teamNumber}
          </text>
        </g>
      </g>
    );
  };

  const modeSwitcher = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1 rounded-lg border border-[#22304a] bg-[#0f1624] p-1">
        {(
          [
            { id: "paths", label: locale === "pt" ? "Trajetos" : "Paths" },
            { id: "routines", label: locale === "pt" ? "Rotinas" : "Autos" },
            { id: "navgrid", label: locale === "pt" ? "Grade AD* (NavGrid)" : "AD* NavGrid" },
            { id: "config", label: locale === "pt" ? "Config & Código" : "Config & Code" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setView(tab.id);
              setSimPlaying(false);
              setSimTimeSec(0);
              setDrag(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-all ${
              view === tab.id
                ? "bg-[#142c4f] border border-[#60a5fa]/70 text-white shadow-sm"
                : "border border-transparent text-slate-400 hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <Button
        size="sm"
        variant={auto.enabled ? "primary" : "outline"}
        className="h-8 px-3 text-xs"
        onClick={() => patchAuto((prev) => ({ ...prev, enabled: !prev.enabled }))}
      >
        <Route className="h-3.5 w-3.5" />
        {auto.enabled ? tr("Autônomos Ativos", "Autos Enabled") : tr("Ativar Autônomos", "Enable Autos")}
      </Button>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={tr("Autônomos · PathPlanner Visualizer", "Autos · PathPlanner Visualizer")}
        description={
          locale === "pt"
            ? "Editor visual estilo PathPlanner: desenhe curvas Bézier, veja velocidade e módulos swerve, posicione eventos e simule os 15s da partida."
            : "PathPlanner-style visualizer: edit Bézier splines, preview speed & swerve modules, place events, and simulate the 15s autonomous period."
        }
        actions={modeSwitcher}
      />

      {isTutorialDemo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-950/25 px-4 py-2 text-xs text-sky-200">
          <span>
            {locale === "pt"
              ? "Demonstração do Tutorial: esta rota de exemplo não altera seu projeto a menos que você a aplique."
              : "Tutorial Demo: this example route does not modify your project unless you apply it."}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs border-sky-400/50 text-sky-100"
            onClick={() => updateProject(applyTutorialAutoExample)}
          >
            {locale === "pt" ? "Usar no projeto" : "Use in project"}
          </Button>
        </div>
      )}

      {!auto.enabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              {tr("Autônomos ainda não incluídos no código Java exportado — você já pode desenhar e simular normalmente aqui.", "Autos are not yet included in the exported Java code — you can still draw and simulate here.")}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => patchAuto((prev) => ({ ...prev, enabled: true }))}
          >
            {tr("Ativar na Exportação", "Enable in Export")}
          </Button>
        </div>
      )}

      {!dtEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              {tr("Drivetrain desativado: usando dimensões padrão (0,62 m) na prévia. Ative a tração na aba Robô para gerar AutoBuilder e settings.json.", "Drivetrain disabled: using default dimensions (0.62 m) in the preview. Enable the drivetrain in the Robot tab to generate AutoBuilder and settings.json.")}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={() => setActiveTab("subsystems")}>
            {tr("Ir para Robô", "Go to Robot")}
          </Button>
        </div>
      )}

      {/* Quick Starter Strip when no paths/routines exist */}
      {paths.length === 0 && auto.routines.length === 0 && view !== "config" && (
        <div className="rounded-xl border border-sky-500/35 bg-[#0f192d] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-sky-100">
            <Sparkles className="h-4 w-4 text-sky-400 shrink-0" />
            <span>{tr("Comece rápido carregando um modelo", "Get started fast by loading a")}{" "}<strong>REBUILT 2026</strong>{" "}{tr("direto no campo:", "template straight onto the field:")}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {REBUILT_AUTO_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.id}
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs border-sky-500/40 hover:border-sky-400"
                onClick={() => applyTemplate(tpl)}
              >
                <Plus className="h-3 w-3 text-sky-400" />
                {tpl.title[locale]}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== VISUALIZER STAGE (PATHS OR ROUTINES) ==================== */}
      {view !== "config" ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT (8 cols): PathPlanner Field Canvas + PreviewSeekbar */}
          <Card data-tour="autonomous-editor" className="xl:col-span-8 overflow-hidden bg-[#0b0f17] border-[#22304a]">
            {/* Fixed Single-Row PathPlanner Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#22304a] bg-[#0f1624] px-3.5 py-2.5">
              {view === "navgrid" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      patchAuto((prev) => ({
                        ...prev,
                        navgrid: {
                          ...prev.navgrid,
                          blockTrenches: !prev.navgrid?.blockTrenches,
                          blockBumps: Boolean(prev.navgrid?.blockBumps),
                        },
                      }))
                    }
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                      auto.navgrid?.blockTrenches
                        ? "bg-rose-600/25 border-rose-400 text-rose-200"
                        : "border-[#22304a] text-slate-300 hover:text-white hover:bg-[#19253d]/60"
                    }`}
                  >
                    {tr("Excluir Trenches", "Exclude Trenches")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchAuto((prev) => ({
                        ...prev,
                        navgrid: {
                          ...prev.navgrid,
                          blockTrenches: Boolean(prev.navgrid?.blockTrenches),
                          blockBumps: !prev.navgrid?.blockBumps,
                        },
                      }))
                    }
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                      auto.navgrid?.blockBumps
                        ? "bg-rose-600/25 border-rose-400 text-rose-200"
                        : "border-[#22304a] text-slate-300 hover:text-white hover:bg-[#19253d]/60"
                    }`}
                  >
                    {tr("Excluir Bumps", "Exclude Bumps")}
                  </button>
                  <div className="flex items-center rounded-md border border-[#22304a] bg-[#0b0f17] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPaintNavgridMode("block")}
                      className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                        paintNavgridMode === "block"
                          ? "bg-rose-600/70 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {tr("Bloquear", "Block")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaintNavgridMode("clear")}
                      className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                        paintNavgridMode === "clear"
                          ? "bg-emerald-600/70 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {tr("Liberar", "Free")}
                    </button>
                  </div>
                  {navgridStats.manualEdits > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        patchAuto((prev) => ({
                          ...prev,
                          navgrid: prev.navgrid
                            ? {
                                blockTrenches: prev.navgrid.blockTrenches,
                                blockBumps: prev.navgrid.blockBumps,
                              }
                            : undefined,
                        }))
                      }
                    >
                      <Eraser className="h-3 w-3" />
                      {tr("Limpar pintura", "Clear painting")}
                    </Button>
                  )}
                </div>
              ) : view === "paths" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activePath?.id ?? ""}
                    onChange={(e) => {
                      setSelectedPathId(e.target.value);
                      setSelectedWpIdx(0);
                      setSimTimeSec(0);
                      setSimPlaying(false);
                    }}
                    className="h-7 rounded-md border border-[#22304a] bg-[#0b111c] px-2.5 text-xs font-mono text-white focus:border-[#60a5fa] outline-none"
                  >
                    {paths.length === 0 ? (
                      <option value="">{tr("(Nenhum trajeto)", "(No paths)")}</option>
                    ) : (
                      paths.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}.path
                        </option>
                      ))
                    )}
                  </select>

                  <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={createNewPath}>
                    <Plus className="h-3 w-3" />
                    {tr("Novo Trajeto", "New Path")}
                  </Button>

                  {activePath && (
                    <button
                      type="button"
                      onClick={() => setAddPointMode((v) => !v)}
                      title={tr("Clique no campo ou segure Shift + Clique para adicionar ponto", "Click the field or hold Shift + Click to add a point")}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                        addPointMode
                          ? "bg-emerald-600/25 border-emerald-400 text-emerald-200"
                          : "border-[#22304a] text-slate-300 hover:text-white hover:bg-[#19253d]/60"
                      }`}
                    >
                      <Plus className="h-3 w-3" />
                      {addPointMode ? tr("Clique no campo...", "Click the field...") : tr("+ Ponto", "+ Point")}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeRoutine?.id ?? ""}
                    onChange={(e) => {
                      setSelectedRoutineId(e.target.value);
                      setSimTimeSec(0);
                      setSimPlaying(false);
                    }}
                    className="h-7 rounded-md border border-[#22304a] bg-[#0b111c] px-2.5 text-xs font-mono text-white focus:border-[#60a5fa] outline-none"
                  >
                    {auto.routines.length === 0 ? (
                      <option value="">{tr("(Nenhuma rotina)", "(No routines)")}</option>
                    ) : (
                      auto.routines.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.fileName}.{r.source === "choreo" ? "traj" : "auto"})
                        </option>
                      ))
                    )}
                  </select>
                  <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={addRoutine}>
                    <Plus className="h-3 w-3" />
                    {tr("Nova Rotina", "New Routine")}
                  </Button>
                </div>
              )}

              {/* PathPlanner Paint Layer Toggles */}
              <div className="flex flex-wrap items-center gap-1">
                {view !== "navgrid" && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowVelocity((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        showVelocity
                          ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                      }`}
                    >
                      {tr("Velocidade", "Velocity")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowModules((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        showModules
                          ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                      }`}
                    >
                      {tr("Módulos", "Modules")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRadius((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        showRadius
                          ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                      }`}
                    >
                      {tr("Raio", "Radius")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowNavgridOverlay((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        showNavgridOverlay
                          ? "bg-rose-600/25 text-rose-200 border-rose-500/50"
                          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                      }`}
                    >
                      NavGrid
                    </button>
                    {userZones.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowZonesOverlay((v) => !v)}
                        className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                          showZonesOverlay
                            ? "bg-sky-600/25 text-sky-200 border-sky-500/50"
                            : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                        }`}
                      >
                        <Layers className="h-3 w-3" />
                        {tr("Zonas", "Zones")}
                      </button>
                    )}
                  </>
                )}
                {view === "paths" && (
                  <>
                    <button
                      type="button"
                      onClick={() => setSnapEnabled((v) => !v)}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        snapEnabled
                          ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                      }`}
                    >
                      {snapEnabled ? "Snap 5cm" : "Livre"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMagnetSnapEnabled((v) => !v)}
                      title={tr("Encosta a borda do robô a 2 cm de paredes, elementos ou zonas de ímã (segure Alt para soltar)", "Snaps the robot edge 2 cm from walls, field elements or magnet zones (hold Alt to release)")}
                      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer transition-colors ${
                        magnetSnapEnabled
                          ? "bg-yellow-500/20 text-yellow-200 border-yellow-400/60"
                          : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                      }`}
                    >
                      <Magnet className="h-3 w-3" />
                      {tr("Ímã", "Magnet")}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setZoomBox(null)}
                  disabled={!zoomBox}
                  title={tr("Roda do mouse: zoom · botão do meio ou direito: arrastar o campo", "Mouse wheel: zoom · middle or right button: pan the field")}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-2 text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60 cursor-pointer disabled:cursor-default disabled:opacity-60"
                >
                  <ZoomIn className="h-3 w-3" />
                  {zoomBox ? tr(`${(baseBox.w / zoomBox.w).toFixed(1)}× · Ver tudo`, `${(baseBox.w / zoomBox.w).toFixed(1)}× · Fit all`) : "1×"}
                </button>
                <div className="flex items-center rounded-md border border-[#22304a] bg-[#0b0f17] p-0.5 text-[11px] ml-1">
                  <button
                    type="button"
                    onClick={() => setSimAlliance("Blue")}
                    className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                      simAlliance === "Blue" ? "bg-blue-600/80 text-white" : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tr("Azul", "Blue")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimAlliance("Red")}
                    className={`rounded px-2 py-0.5 font-medium cursor-pointer ${
                      simAlliance === "Red" ? "bg-rose-600/80 text-white" : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tr("Vermelho", "Red")}
                  </button>
                </div>
              </div>
            </div>

            {/* Interactive SVG Field Stage */}
            <div className="relative bg-[#070b12] px-3 py-2.5">
              {(trajectoryCollisions.length > 0 ||
                (view === "routines" && autoSimulation.breaks.length > 0)) && (
                <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 flex flex-wrap items-center justify-center gap-2">
                  {view === "routines" && autoSimulation.breaks.length > 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-500/60 bg-amber-950/90 px-3 py-1.5 text-[11px] text-amber-100 shadow-lg backdrop-blur-sm">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <span>
                        {tr("Salto de", "Jump of")}{" "}{autoSimulation.breaks[0].gapMeters.toFixed(2)}{" "}{tr("m entre", "m between")}{" "}
                        <strong className="font-mono">{autoSimulation.breaks[0].fromPathName}</strong> e{" "}
                        <strong className="font-mono">{autoSimulation.breaks[0].toPathName}</strong>
                      </span>
                    </div>
                  )}
                  {trajectoryCollisions.length > 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-950/90 px-3 py-1.5 text-[11px] text-rose-100 shadow-lg backdrop-blur-sm">
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      <span>
                        {tr("Rota cruza:", "Route crosses:")}{" "}
                        <strong className="font-mono">
                          {trajectoryCollisions.map((c) => c.label).join(", ")}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
              )}

              <svg
                ref={svgRef}
                viewBox={(() => {
                  const b = zoomBox ?? baseBox;
                  return `${b.x} ${b.y} ${b.w} ${b.h}`;
                })()}
                onContextMenu={(e) => e.preventDefault()}
                onMouseDown={handleSvgMouseDown}
                onMouseMove={handleSvgMouseMove}
                onMouseUp={handleSvgMouseUp}
                onMouseLeave={handleSvgMouseUp}
                className={`w-full h-auto block select-none ${
                  view === "navgrid" || addPointMode || pickRoutineAimMode
                    ? "cursor-crosshair"
                    : "cursor-default"
                }`}
              >
                <RebuiltFieldBackdrop fieldL={fieldL} fieldW={fieldW} showRebuilt showGrid idPrefix="pp" />

                {/* ---------- ARENA ZONES OVERLAY (SHARED LAYER) ---------- */}
                {showZonesOverlay && userZones.length > 0 && (
                  <g className="pointer-events-none">
                    {userZones.map((z) => {
                      const shape = getActiveZoneShape(z, simAlliance, fieldL, fieldW);
                      const color =
                        z.colorHex ??
                        (z.type === "forbidden"
                          ? "#f43f5e"
                          : z.type === "magnet"
                            ? "#c084fc"
                            : z.type === "speedLimit"
                              ? "#facc15"
                              : z.type === "suction"
                                ? "#34d399"
                                : z.type === "repulsion"
                                  ? "#fb923c"
                                  : "#38bdf8");
                      if (shape.kind === "rectangle") {
                        const minX = Math.min(shape.x1, shape.x2);
                        const maxY = Math.max(shape.y1, shape.y2);
                        return (
                          <rect
                            key={`ppz-${z.id}`}
                            x={minX}
                            y={fieldW - maxY}
                            width={Math.abs(shape.x2 - shape.x1)}
                            height={Math.abs(shape.y2 - shape.y1)}
                            rx={0.06}
                            fill={color}
                            fillOpacity={0.14}
                            stroke={color}
                            strokeOpacity={0.65}
                            strokeWidth={0.035}
                            strokeDasharray="0.16 0.1"
                          />
                        );
                      }
                      if (shape.kind === "circle") {
                        return (
                          <circle
                            key={`ppz-${z.id}`}
                            cx={shape.cx}
                            cy={fieldW - shape.cy}
                            r={shape.radius}
                            fill={color}
                            fillOpacity={0.14}
                            stroke={color}
                            strokeOpacity={0.65}
                            strokeWidth={0.035}
                            strokeDasharray="0.16 0.1"
                          />
                        );
                      }
                      return (
                        <polygon
                          key={`ppz-${z.id}`}
                          points={shape.vertices.map((v) => `${v.x},${fieldW - v.y}`).join(" ")}
                          fill={color}
                          fillOpacity={0.14}
                          stroke={color}
                          strokeOpacity={0.65}
                          strokeWidth={0.035}
                          strokeDasharray="0.16 0.1"
                        />
                      );
                    })}
                  </g>
                )}

                {/* ---------- PATHPLANNER AD* NAVGRID LAYER (0.2m CELLS) ---------- */}
                {(view === "navgrid" || showNavgridOverlay) && (
                  <g className="pointer-events-none">
                    <path
                      d={navgridGridPathD}
                      stroke="#334155"
                      strokeOpacity={view === "navgrid" ? 0.42 : 0.22}
                      strokeWidth={0.014}
                      fill="none"
                    />
                    {navgridBlockedRects.map((rc) => (
                      <rect
                        key={rc.key}
                        x={rc.x}
                        y={rc.y}
                        width={rc.w}
                        height={rc.h}
                        fill="#f43f5e"
                        fillOpacity={view === "navgrid" ? 0.55 : 0.35}
                        stroke="#fb7185"
                        strokeOpacity={view === "navgrid" ? 0.4 : 0.2}
                        strokeWidth={0.014}
                      />
                    ))}
                    {view === "navgrid" &&
                      (project.drivetrain?.teleopPathfinding ?? [])
                        .filter((tp) => tp.mode === "pose")
                        .map((tp) => {
                          const pt = dispPt({
                            x: tp.allianceFlip && simAlliance === "Red" ? fieldL - tp.x : tp.x,
                            y: tp.allianceFlip && simAlliance === "Red" ? fieldW - tp.y : tp.y,
                          });
                          return (
                            <g key={`ng-tp-${tp.id}`}>
                              <circle
                                cx={pt.x}
                                cy={fieldW - pt.y}
                                r={0.18}
                                fill="#0ea5e9"
                                fillOpacity={0.35}
                                stroke="#38bdf8"
                                strokeWidth={0.04}
                              />
                              <text
                                x={pt.x}
                                y={fieldW - pt.y - 0.28}
                                textAnchor="middle"
                                fill="#bae6fd"
                                fontSize={0.17}
                                fontFamily="monospace"
                                fontWeight={700}
                              >
                                AD* {tp.name}
                              </text>
                            </g>
                          );
                        })}
                  </g>
                )}

                {/* ---------- PATHS MODE RENDERING ---------- */}
                {view === "paths" && activePath && pathTrajectory && (
                  <g>
                    {/* Robot Clearance Radius Sweep */}
                    {showRadius && pathTrajectory.states.length > 1 && (
                      <polyline
                        points={pathTrajectory.states
                          .map((st) => {
                            const pt = dispPt({ x: st.x, y: st.y });
                            return `${pt.x},${fieldW - pt.y}`;
                          })
                          .join(" ")}
                        fill="none"
                        stroke="#64748b"
                        strokeOpacity={0.22}
                        strokeWidth={Math.hypot(activeSimConfig.robotLength, activeSimConfig.robotWidth)}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="pointer-events-none"
                      />
                    )}

                    {/* Constraint Zones (thick orange band over the limited span) */}
                    {(activePath.constraintZones ?? []).map((cz) => {
                      const lo = Math.min(cz.minWaypointRelativePos, cz.maxWaypointRelativePos);
                      const hi = Math.max(cz.minWaypointRelativePos, cz.maxWaypointRelativePos);
                      const span = pathTrajectory.states.filter(
                        (st) => st.waypointRelativePos >= lo && st.waypointRelativePos <= hi,
                      );
                      if (span.length < 2) return null;
                      return (
                        <polyline
                          key={`cz-${cz.id}`}
                          points={span
                            .map((st) => {
                              const pt = dispPt({ x: st.x, y: st.y });
                              return `${pt.x},${fieldW - pt.y}`;
                            })
                            .join(" ")}
                          fill="none"
                          stroke="#fb923c"
                          strokeOpacity={cz.id === selectedConstraintId ? 0.6 : 0.35}
                          strokeWidth={0.26}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="pointer-events-none"
                        />
                      );
                    })}

                    {/* Trajectory Curve */}
                    {pathTrajectory.states.length > 1 && (
                      <polyline
                        points={pathTrajectory.states
                          .map((st) => {
                            const pt = dispPt({ x: st.x, y: st.y });
                            return `${pt.x},${fieldW - pt.y}`;
                          })
                          .join(" ")}
                        fill="none"
                        stroke="#60a5fa"
                        strokeOpacity={showVelocity ? 0.55 : 0.9}
                        strokeWidth={0.075}
                        strokeLinecap="round"
                        className="pointer-events-none"
                      />
                    )}

                    {/* Velocity State Dots (PathPlanner Red->Orange->Yellow->Green) */}
                    {showVelocity &&
                      pathTrajectory.states
                        .filter((_, idx) => idx % 2 === 0 || idx === pathTrajectory.states.length - 1)
                        .map((st, idx) => {
                          const pt = dispPt({ x: st.x, y: st.y });
                          const norm = st.velMps / Math.max(0.5, pathTrajectory.maxVelMps);
                          return (
                            <circle
                              key={`vel-${idx}`}
                              cx={pt.x}
                              cy={fieldW - pt.y}
                              r={0.075}
                              fill={velocityToHeatColor(norm)}
                              className="pointer-events-none"
                            />
                          );
                        })}

                    {/* Start & End Robot Pose Squares (drag body to move point, drag handle to aim rotation) */}
                    {([0, activePath.waypoints.length - 1] as const).map((wpIdx) => {
                      const isStart = wpIdx === 0;
                      const wp = activePath.waypoints[wpIdx];
                      if (!wp) return null;
                      const dPos = dispPt(wp.anchor);
                      const fallbackRad = samplePathAtRelativePos(
                        activePath.waypoints,
                        isStart ? 0 : Math.max(0, activePath.waypoints.length - 1),
                      ).headingRad;
                      const rawDeg = activeSimConfig.holonomic
                        ? isStart
                          ? (activePath.idealStartingState?.rotation ?? 0)
                          : (activePath.goalEndState?.rotation ?? 0)
                        : radToDeg(
                            activePath.reversed ? fallbackRad + Math.PI : fallbackRad,
                          );
                      const rawRad = degToRad(rawDeg);
                      const dRotRad = dispAngleRad(rawRad);
                      const knobDist = Math.max(0.62, activeSimConfig.robotLength / 2 + 0.28);
                      const dKnob = dispPt({
                        x: wp.anchor.x + knobDist * Math.cos(rawRad),
                        y: wp.anchor.y + knobDist * Math.sin(rawRad),
                      });
                      const isSel = selectedWpIdx === wpIdx;
                      const strokeColor = isStart ? "#22c55e" : "#fb7185";
                      const fillColor = isStart ? "#16a34a" : "#e11d48";
                      const rotLabel = `${Math.round(rawDeg)}°`;
                      return (
                        <g key={`endpose-${isStart ? "start" : "end"}`}>
                          {activeSimConfig.holonomic && (
                            <line
                              x1={dPos.x}
                              y1={fieldW - dPos.y}
                              x2={dKnob.x}
                              y2={fieldW - dKnob.y}
                              stroke={strokeColor}
                              strokeOpacity={0.85}
                              strokeWidth={0.045}
                              className="pointer-events-none"
                            />
                          )}
                          <g
                            transform={`translate(${dPos.x}, ${fieldW - dPos.y}) rotate(${(-dRotRad * 180) / Math.PI})`}
                            className="cursor-move"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedWpIdx(wpIdx);
                              setOpenWpTree(true);
                              setDrag({ kind: "anchor", index: wpIdx });
                            }}
                          >
                            <rect
                              x={-activeSimConfig.robotLength / 2}
                              y={-activeSimConfig.robotWidth / 2}
                              width={activeSimConfig.robotLength}
                              height={activeSimConfig.robotWidth}
                              rx={0.08}
                              fill={fillColor}
                              fillOpacity={isSel ? 0.22 : 0.12}
                              stroke={isSel ? "#f59e0b" : strokeColor}
                              strokeWidth={isSel ? 0.06 : 0.045}
                            />
                            <rect
                              x={-activeSimConfig.wheelBase / 2}
                              y={-activeSimConfig.trackWidth / 2}
                              width={activeSimConfig.wheelBase}
                              height={activeSimConfig.trackWidth}
                              rx={0.04}
                              fill="none"
                              stroke={strokeColor}
                              strokeOpacity={0.45}
                              strokeWidth={0.025}
                              strokeDasharray="0.1 0.06"
                            />
                            <polygon
                              points={`${activeSimConfig.robotLength / 2 - 0.07},0 ${activeSimConfig.robotLength / 2 - 0.25},-0.1 ${activeSimConfig.robotLength / 2 - 0.25},0.1`}
                              fill={strokeColor}
                            />
                          </g>
                          {activeSimConfig.holonomic && (
                            <circle
                              cx={dKnob.x}
                              cy={fieldW - dKnob.y}
                              r={0.135}
                              fill={isSel ? "#f59e0b" : strokeColor}
                              stroke="#0b0f17"
                              strokeWidth={0.04}
                              className="cursor-pointer"
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                setSelectedWpIdx(wpIdx);
                                setOpenWpTree(true);
                                setDrag({ kind: isStart ? "startRotHeading" : "endRotHeading" });
                              }}
                            />
                          )}
                          <text
                            x={dKnob.x}
                            y={fieldW - dKnob.y + (dKnob.y > fieldW * 0.5 ? 0.3 : -0.3)}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={strokeColor}
                            fontSize={0.145}
                            fontFamily="monospace"
                            fontWeight={700}
                            className="pointer-events-none"
                          >
                            {isStart ? `S ${rotLabel}` : `F ${rotLabel}`}
                          </text>
                        </g>
                      );
                    })}

                    {/* Point-Towards Zones (aiming span + dashed sightlines + draggable target crosshair) */}
                    {(activePath.pointTowardsZones ?? []).map((pz) => {
                      const minRel = Math.min(pz.minWaypointRelativePos, pz.maxWaypointRelativePos);
                      const maxRel = Math.max(pz.minWaypointRelativePos, pz.maxWaypointRelativePos);
                      const spanPts = pathTrajectory.states
                        .filter(
                          (st) =>
                            st.waypointRelativePos >= minRel - 0.01 &&
                            st.waypointRelativePos <= maxRel + 0.01,
                        )
                        .map((st) => {
                          const pt = dispPt({ x: st.x, y: st.y });
                          return `${pt.x},${fieldW - pt.y}`;
                        })
                        .join(" ");
                      const startPos = dispPt(samplePathAtRelativePos(activePath.waypoints, minRel));
                      const midPos = dispPt(
                        samplePathAtRelativePos(activePath.waypoints, (minRel + maxRel) * 0.5),
                      );
                      const endPos = dispPt(samplePathAtRelativePos(activePath.waypoints, maxRel));
                      const targetPt = dispPt(pz.fieldPosition);
                      const isSel = pz.id === selectedPointTowardsId;
                      return (
                        <g key={pz.id}>
                          {spanPts && (
                            <polyline
                              points={spanPts}
                              fill="none"
                              stroke={isSel ? "#67e8f9" : "#22d3ee"}
                              strokeOpacity={isSel ? 0.85 : 0.55}
                              strokeWidth={0.115}
                              strokeLinecap="round"
                              className="pointer-events-none"
                            />
                          )}
                          {[startPos, midPos, endPos].map((sp, sIdx) => (
                            <line
                              key={`${pz.id}-ray-${sIdx}`}
                              x1={sp.x}
                              y1={fieldW - sp.y}
                              x2={targetPt.x}
                              y2={fieldW - targetPt.y}
                              stroke="#22d3ee"
                              strokeOpacity={sIdx === 1 ? 0.5 : 0.25}
                              strokeWidth={0.03}
                              strokeDasharray="0.14 0.1"
                              className="pointer-events-none"
                            />
                          ))}
                          <circle
                            cx={startPos.x}
                            cy={fieldW - startPos.y}
                            r={0.12}
                            fill="#22d3ee"
                            stroke="#0b0f17"
                            strokeWidth={0.035}
                            className="cursor-grab"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedPointTowardsId(pz.id);
                              setOpenPointTowardsTree(true);
                              setDrag({ kind: "pointTowardsStart", id: pz.id });
                            }}
                          />
                          <circle
                            cx={endPos.x}
                            cy={fieldW - endPos.y}
                            r={0.12}
                            fill="#06b6d4"
                            stroke="#0b0f17"
                            strokeWidth={0.035}
                            className="cursor-grab"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedPointTowardsId(pz.id);
                              setOpenPointTowardsTree(true);
                              setDrag({ kind: "pointTowardsEnd", id: pz.id });
                            }}
                          />
                          <g
                            className="cursor-move"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedPointTowardsId(pz.id);
                              setOpenPointTowardsTree(true);
                              setDrag({ kind: "pointTowardsTarget", id: pz.id });
                            }}
                          >
                            <circle
                              cx={targetPt.x}
                              cy={fieldW - targetPt.y}
                              r={isSel ? 0.34 : 0.28}
                              fill="#083344"
                              fillOpacity={0.75}
                              stroke={isSel ? "#f59e0b" : "#22d3ee"}
                              strokeWidth={0.045}
                            />
                            <line
                              x1={targetPt.x - 0.36}
                              y1={fieldW - targetPt.y}
                              x2={targetPt.x + 0.36}
                              y2={fieldW - targetPt.y}
                              stroke="#67e8f9"
                              strokeWidth={0.035}
                            />
                            <line
                              x1={targetPt.x}
                              y1={fieldW - targetPt.y - 0.36}
                              x2={targetPt.x}
                              y2={fieldW - targetPt.y + 0.36}
                              stroke="#67e8f9"
                              strokeWidth={0.035}
                            />
                            <circle
                              cx={targetPt.x}
                              cy={fieldW - targetPt.y}
                              r={0.09}
                              fill="#ecfeff"
                            />
                            <rect
                              x={clamp(targetPt.x - 0.9, 0.05, fieldL - 1.85)}
                              y={Math.max(0.05, fieldW - targetPt.y - 0.68)}
                              width={1.8}
                              height={0.3}
                              rx={0.06}
                              fill="#082f49"
                              fillOpacity={0.92}
                              stroke={isSel ? "#f59e0b" : "#22d3ee"}
                              strokeWidth={0.025}
                            />
                            <text
                              x={clamp(targetPt.x, 0.95, fieldL - 0.95)}
                              y={Math.max(0.2, fieldW - targetPt.y - 0.53)}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#a5f3fc"
                              fontSize={0.15}
                              fontFamily="monospace"
                              fontWeight={700}
                            >
                              {pz.name}
                            </text>
                          </g>
                        </g>
                      );
                    })}

                    {/* Rotation Targets (Ghost silhouette + draggable heading knob) */}
                    {activePath.rotationTargets.map((rt) => {
                      const pos = samplePathAtRelativePos(activePath.waypoints, rt.waypointRelativePos);
                      const dPos = dispPt(pos);
                      const dRotRad = dispAngleRad(degToRad(rt.rotationDegrees));
                      const knobRaw = {
                        x: pos.x + 0.65 * Math.cos(degToRad(rt.rotationDegrees)),
                        y: pos.y + 0.65 * Math.sin(degToRad(rt.rotationDegrees)),
                      };
                      const dKnob = dispPt(knobRaw);
                      const isSel = rt.id === selectedRotId;
                      return (
                        <g key={rt.id}>
                          <line
                            x1={dPos.x}
                            y1={fieldW - dPos.y}
                            x2={dKnob.x}
                            y2={fieldW - dKnob.y}
                            stroke="#a855f7"
                            strokeWidth={0.04}
                            className="pointer-events-none"
                          />
                          <g
                            transform={`translate(${dPos.x}, ${fieldW - dPos.y}) rotate(${(-dRotRad * 180) / Math.PI})`}
                            className="cursor-grab"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedRotId(rt.id);
                              setOpenRotTree(true);
                              setDrag({ kind: "rotTargetPos", id: rt.id });
                            }}
                          >
                            <rect
                              x={-activeSimConfig.robotLength / 2}
                              y={-activeSimConfig.robotWidth / 2}
                              width={activeSimConfig.robotLength}
                              height={activeSimConfig.robotWidth}
                              rx={0.07}
                              fill="#a855f7"
                              fillOpacity={isSel ? 0.22 : 0.1}
                              stroke={isSel ? "#f59e0b" : "#c084fc"}
                              strokeWidth={isSel ? 0.055 : 0.035}
                              strokeDasharray="0.14 0.08"
                            />
                            <polygon
                              points={`${activeSimConfig.robotLength / 2 - 0.08},0 ${activeSimConfig.robotLength / 2 - 0.26},-0.1 ${activeSimConfig.robotLength / 2 - 0.26},0.1`}
                              fill="#e9d5ff"
                            />
                          </g>
                          <circle
                            cx={dKnob.x}
                            cy={fieldW - dKnob.y}
                            r={0.13}
                            fill={isSel ? "#f59e0b" : "#c084fc"}
                            stroke="#0b0f17"
                            strokeWidth={0.04}
                            className="cursor-pointer"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedRotId(rt.id);
                              setDrag({ kind: "rotTargetHeading", id: rt.id });
                            }}
                          />
                        </g>
                      );
                    })}

                    {/* Event Markers (Diamond pins draggable along spline + optional zoned span + RobotRequest badge) */}
                    {activePath.eventMarkers.map((em, emIdx) => {
                      const pos = samplePathAtRelativePos(activePath.waypoints, em.waypointRelativePos);
                      const dPos = dispPt(pos);
                      const hasZoneEnd = typeof em.endWaypointRelativePos === "number";
                      const endRel = hasZoneEnd
                        ? Math.max(em.waypointRelativePos, em.endWaypointRelativePos!)
                        : em.waypointRelativePos;
                      const dEndPos = hasZoneEnd
                        ? dispPt(samplePathAtRelativePos(activePath.waypoints, endRel))
                        : null;
                      const zoneSpanPts = hasZoneEnd
                        ? pathTrajectory.states
                            .filter(
                              (st) =>
                                st.waypointRelativePos >= em.waypointRelativePos - 0.01 &&
                                st.waypointRelativePos <= endRel + 0.01,
                            )
                            .map((st) => {
                              const pt = dispPt({ x: st.x, y: st.y });
                              return `${pt.x},${fieldW - pt.y}`;
                            })
                            .join(" ")
                        : "";
                      const isSel = em.id === selectedMarkerId;
                      const linkedReq = em.request ?? mappedByName.get(em.commandName)?.request;
                      const reqColor = linkedReq
                        ? (requestColorMap.get(linkedReq) ?? "#34d399")
                        : "#eab308";
                      const pillLabel = `⚡ ${linkedReq ?? em.commandName}${
                        linkedReq && em.commandName !== linkedReq ? ` (${em.commandName})` : ""
                      }`;
                      const pillW = clamp(pillLabel.length * 0.095 + 0.34, 1.3, 3.6);
                      const labelRowOffset = (emIdx % 2) * 0.36;
                      return (
                        <g key={em.id}>
                          {hasZoneEnd && zoneSpanPts && (
                            <polyline
                              points={zoneSpanPts}
                              fill="none"
                              stroke={reqColor}
                              strokeOpacity={isSel ? 0.85 : 0.5}
                              strokeWidth={0.11}
                              strokeLinecap="round"
                              className="pointer-events-none"
                            />
                          )}
                          <g
                            className="cursor-grab"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedMarkerId(em.id);
                              setOpenMarkerTree(true);
                              setDrag({ kind: "eventMarker", id: em.id });
                            }}
                          >
                            <polygon
                              points={`${dPos.x},${fieldW - dPos.y - 0.19} ${dPos.x + 0.19},${fieldW - dPos.y} ${dPos.x},${fieldW - dPos.y + 0.19} ${dPos.x - 0.19},${fieldW - dPos.y}`}
                              fill={isSel ? "#f59e0b" : reqColor}
                              stroke="#0b0f17"
                              strokeWidth={0.045}
                            />
                            <rect
                              x={clamp(dPos.x - pillW / 2, 0.05, fieldL - pillW - 0.05)}
                              y={Math.max(0.05, fieldW - dPos.y - 0.56 - labelRowOffset)}
                              width={pillW}
                              height={0.3}
                              rx={0.06}
                              fill="#0c1526"
                              fillOpacity={0.92}
                              stroke={isSel ? "#f59e0b" : reqColor}
                              strokeWidth={0.03}
                            />
                            <text
                              x={clamp(dPos.x, pillW / 2 + 0.05, fieldL - pillW / 2 - 0.05)}
                              y={Math.max(0.2, fieldW - dPos.y - 0.41 - labelRowOffset)}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#f8fafc"
                              fontSize={0.15}
                              fontFamily="monospace"
                              fontWeight={700}
                            >
                              {pillLabel}
                            </text>
                          </g>
                          {dEndPos && (
                            <polygon
                              points={`${dEndPos.x},${fieldW - dEndPos.y - 0.15} ${dEndPos.x + 0.15},${fieldW - dEndPos.y} ${dEndPos.x},${fieldW - dEndPos.y + 0.15} ${dEndPos.x - 0.15},${fieldW - dEndPos.y}`}
                              fill={isSel ? "#fb923c" : "#eab308"}
                              stroke="#0b0f17"
                              strokeWidth={0.04}
                              className="cursor-grab"
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                setSelectedMarkerId(em.id);
                                setOpenMarkerTree(true);
                                setDrag({ kind: "eventMarkerEnd", id: em.id });
                              }}
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* Bézier Tangent Handles & Waypoint Anchors */}
                    {activePath.waypoints.map((wp, idx) => {
                      const a = dispPt(wp.anchor);
                      const prevC = wp.prevControl ? dispPt(wp.prevControl) : null;
                      const nextC = wp.nextControl ? dispPt(wp.nextControl) : null;
                      const isStart = idx === 0;
                      const isEnd = idx === activePath.waypoints.length - 1;
                      const isSel = idx === selectedWpIdx;
                      const anchorFill = isStart ? "#22c55e" : isEnd ? "#ef4444" : "#38bdf8";

                      return (
                        <g key={`wp-${idx}`}>
                          {prevC && (
                            <>
                              <line
                                x1={a.x}
                                y1={fieldW - a.y}
                                x2={prevC.x}
                                y2={fieldW - prevC.y}
                                stroke="#94a3b8"
                                strokeOpacity={0.7}
                                strokeWidth={0.032}
                              />
                              <circle
                                cx={prevC.x}
                                cy={fieldW - prevC.y}
                                r={0.115}
                                fill="#0f172a"
                                stroke="#93c5fd"
                                strokeWidth={0.04}
                                className="cursor-grab active:cursor-grabbing"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedWpIdx(idx);
                                  setDrag({ kind: "prevControl", index: idx });
                                }}
                              />
                            </>
                          )}
                          {nextC && (
                            <>
                              <line
                                x1={a.x}
                                y1={fieldW - a.y}
                                x2={nextC.x}
                                y2={fieldW - nextC.y}
                                stroke="#94a3b8"
                                strokeOpacity={0.7}
                                strokeWidth={0.032}
                              />
                              <circle
                                cx={nextC.x}
                                cy={fieldW - nextC.y}
                                r={0.115}
                                fill="#0f172a"
                                stroke="#38bdf8"
                                strokeWidth={0.04}
                                className="cursor-grab active:cursor-grabbing"
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  setSelectedWpIdx(idx);
                                  setDrag({ kind: "nextControl", index: idx });
                                }}
                              />
                            </>
                          )}
                          <circle
                            cx={a.x}
                            cy={fieldW - a.y}
                            r={isSel ? 0.21 : 0.165}
                            fill={anchorFill}
                            stroke={isSel ? "#f59e0b" : "#0b0f17"}
                            strokeWidth={isSel ? 0.065 : 0.045}
                            className="cursor-move"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setSelectedWpIdx(idx);
                              setOpenWpTree(true);
                              setDrag({ kind: "anchor", index: idx });
                            }}
                          />
                          {wp.linkedName && (
                            <circle
                              cx={a.x}
                              cy={fieldW - a.y}
                              r={0.3}
                              fill="none"
                              stroke="#2dd4bf"
                              strokeWidth={0.035}
                              strokeDasharray="0.08 0.06"
                              className="pointer-events-none"
                            >
                              <title>{tr(`Ligado: ${wp.linkedName}`, `Linked: ${wp.linkedName}`)}</title>
                            </circle>
                          )}
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* ---------- ROUTINES MODE RENDERING (ALL AUTO PATHS + BREAK WARNINGS) ---------- */}
                {view === "routines" && (
                  <g>
                    {autoSimulation.segments.map((seg, segIdx) => {
                      if (seg.kind !== "path" || !seg.trajectory) return null;
                      const isActiveSeg = segIdx === sampledAuto.activeSegmentIndex;
                      const ptsStr = seg.trajectory.states
                        .map((st) => {
                          const pt = dispPt({ x: st.x, y: st.y });
                          return `${pt.x},${fieldW - pt.y}`;
                        })
                        .join(" ");
                      const firstPt = dispPt({
                        x: seg.trajectory.states[0].x,
                        y: seg.trajectory.states[0].y,
                      });
                      const lastSt = seg.trajectory.states[seg.trajectory.states.length - 1];
                      const lastPt = dispPt({ x: lastSt.x, y: lastSt.y });

                      return (
                        <g
                          key={`${seg.stepId}-${segIdx}`}
                          className="cursor-pointer"
                          onClick={() => {
                            if (seg.pathDoc && !seg.pathDoc.id.startsWith("fallback-")) {
                              setSelectedPathId(seg.pathDoc.id);
                              setView("paths");
                              setSimPlaying(false);
                              setSimTimeSec(0);
                            }
                          }}
                        >
                          {showRadius && (
                            <polyline
                              points={ptsStr}
                              fill="none"
                              stroke="#64748b"
                              strokeOpacity={0.16}
                              strokeWidth={Math.hypot(
                                activeSimConfig.robotLength,
                                activeSimConfig.robotWidth,
                              )}
                              strokeLinecap="round"
                            />
                          )}
                          <polyline
                            points={ptsStr}
                            fill="none"
                            stroke={isActiveSeg ? "#38bdf8" : "#64748b"}
                            strokeOpacity={isActiveSeg ? 0.95 : 0.55}
                            strokeWidth={isActiveSeg ? 0.085 : 0.055}
                            strokeLinecap="round"
                          />
                          {showVelocity &&
                            isActiveSeg &&
                            seg.trajectory.states
                              .filter((_, idx) => idx % 2 === 0)
                              .map((st, idx) => {
                                const pt = dispPt({ x: st.x, y: st.y });
                                const norm = st.velMps / Math.max(0.5, seg.trajectory!.maxVelMps);
                                return (
                                  <circle
                                    key={`rvel-${segIdx}-${idx}`}
                                    cx={pt.x}
                                    cy={fieldW - pt.y}
                                    r={0.07}
                                    fill={velocityToHeatColor(norm)}
                                  />
                                );
                              })}
                          <circle cx={firstPt.x} cy={fieldW - firstPt.y} r={0.14} fill="#22c55e" stroke="#0b0f17" strokeWidth={0.03} />
                          <circle cx={lastPt.x} cy={fieldW - lastPt.y} r={0.14} fill="#ef4444" stroke="#0b0f17" strokeWidth={0.03} />
                        </g>
                      );
                    })}

                    {/* Choreo .traj preview (samples read on import / folder scan) */}
                    {activeRoutine?.source === "choreo" &&
                      (activeRoutine.previewSamples?.length ?? 0) > 1 &&
                      (() => {
                        const samples = activeRoutine.previewSamples!;
                        const pts = samples.map((s) => dispPt({ x: s.x, y: s.y }));
                        const first = pts[0];
                        const last = pts[pts.length - 1];
                        return (
                          <g className="pointer-events-none">
                            <polyline
                              points={pts.map((p) => `${p.x},${fieldW - p.y}`).join(" ")}
                              fill="none"
                              stroke="#e879f9"
                              strokeOpacity={0.9}
                              strokeWidth={0.075}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <circle cx={first.x} cy={fieldW - first.y} r={0.14} fill="#22c55e" stroke="#0b0f17" strokeWidth={0.03} />
                            <circle cx={last.x} cy={fieldW - last.y} r={0.14} fill="#ef4444" stroke="#0b0f17" strokeWidth={0.03} />
                            <text
                              x={first.x}
                              y={Math.max(0.25, fieldW - first.y - 0.28)}
                              textAnchor="middle"
                              fill="#f5d0fe"
                              stroke="#0b0f17"
                              strokeWidth={0.06}
                              strokeLinejoin="round"
                              paintOrder="stroke"
                              fontSize={0.16}
                              fontFamily="monospace"
                              fontWeight={700}
                            >
                              Choreo · {samples[samples.length - 1].t.toFixed(1)} s
                            </text>
                          </g>
                        );
                      })()}

                    {/* Break Warnings (dashed orange connector matching _paintBreakWarning) */}
                    {autoSimulation.breaks.map((brk, idx) => {
                      const a = dispPt(brk.from);
                      const b = dispPt(brk.to);
                      return (
                        <g key={`brk-${idx}`} className="pointer-events-none">
                          <line
                            x1={a.x}
                            y1={fieldW - a.y}
                            x2={b.x}
                            y2={fieldW - b.y}
                            stroke="#f59e0b"
                            strokeWidth={0.055}
                            strokeDasharray="0.16 0.12"
                          />
                          <circle cx={(a.x + b.x) / 2} cy={fieldW - (a.y + b.y) / 2} r={0.2} fill="#f59e0b" />
                          <text
                            x={(a.x + b.x) / 2}
                            y={fieldW - (a.y + b.y) / 2}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#0b0f17"
                            fontSize={0.22}
                            fontWeight={900}
                          >
                            !
                          </text>
                        </g>
                      );
                    })}

                    {/* Event marker diamonds along routine */}
                    {autoSimulation.events.map((ev) => {
                      const pt = dispPt({ x: ev.x, y: ev.y });
                      return (
                        <polygon
                          key={`rev-${ev.id}`}
                          points={`${pt.x},${fieldW - pt.y - 0.15} ${pt.x + 0.15},${fieldW - pt.y} ${pt.x},${fieldW - pt.y + 0.15} ${pt.x - 0.15},${fieldW - pt.y}`}
                          fill="#facc15"
                          stroke="#0b0f17"
                          strokeWidth={0.035}
                          className="pointer-events-none"
                        />
                      );
                    })}

                    {/* Routine Whole-Auto Aim Target Crosshair */}
                    {isHolonomicDt &&
                      activeRoutine?.aimTarget?.enabled &&
                      (() => {
                        const tPt = dispPt({
                          x: activeRoutine.aimTarget.x,
                          y: activeRoutine.aimTarget.y,
                        });
                        return (
                          <g
                            className="cursor-move"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              setDrag({ kind: "routineAimTarget" });
                            }}
                          >
                            <circle
                              cx={tPt.x}
                              cy={fieldW - tPt.y}
                              r={0.32}
                              fill="#083344"
                              fillOpacity={0.8}
                              stroke="#22d3ee"
                              strokeWidth={0.05}
                            />
                            <line
                              x1={tPt.x - 0.4}
                              y1={fieldW - tPt.y}
                              x2={tPt.x + 0.4}
                              y2={fieldW - tPt.y}
                              stroke="#67e8f9"
                              strokeWidth={0.035}
                            />
                            <line
                              x1={tPt.x}
                              y1={fieldW - tPt.y - 0.4}
                              x2={tPt.x}
                              y2={fieldW - tPt.y + 0.4}
                              stroke="#67e8f9"
                              strokeWidth={0.035}
                            />
                            <text
                              x={tPt.x}
                              y={Math.max(0.25, fieldW - tPt.y - 0.48)}
                              textAnchor="middle"
                              fill="#a5f3fc"
                              fontSize={0.17}
                              fontFamily="monospace"
                              fontWeight={700}
                            >
                              🎯 {activeRoutine.aimTarget.label ?? tr("Alvo Auto", "Auto Target")}
                            </text>
                          </g>
                        );
                      })()}
                  </g>
                )}

                {/* Bumper Magnet Snap Highlight (Yellow Side + Target Edge) */}
                {view === "paths" &&
                  activeMagnetSnap?.snapped &&
                  activeMagnetSnap.bumperSegment &&
                  activeMagnetSnap.edgeSegment &&
                  (() => {
                    const b1 = dispPt(activeMagnetSnap.bumperSegment[0]);
                    const b2 = dispPt(activeMagnetSnap.bumperSegment[1]);
                    const e1 = dispPt(activeMagnetSnap.edgeSegment[0]);
                    const e2 = dispPt(activeMagnetSnap.edgeSegment[1]);
                    const mx = (b1.x + b2.x) / 2;
                    const my = fieldW - (b1.y + b2.y) / 2;
                    return (
                      <g className="pointer-events-none">
                        <line
                          x1={e1.x}
                          y1={fieldW - e1.y}
                          x2={e2.x}
                          y2={fieldW - e2.y}
                          stroke="#facc15"
                          strokeWidth={0.08}
                          strokeLinecap="round"
                          strokeOpacity={0.95}
                        />
                        <line
                          x1={b1.x}
                          y1={fieldW - b1.y}
                          x2={b2.x}
                          y2={fieldW - b2.y}
                          stroke="#fde047"
                          strokeWidth={0.11}
                          strokeLinecap="round"
                        />
                        <circle cx={b1.x} cy={fieldW - b1.y} r={0.08} fill="#facc15" />
                        <circle cx={b2.x} cy={fieldW - b2.y} r={0.08} fill="#facc15" />
                        <rect
                          x={clamp(mx - 0.9, 0.05, fieldL - 1.85)}
                          y={Math.max(0.05, my - 0.5)}
                          width={1.8}
                          height={0.3}
                          rx={0.06}
                          fill="#422006"
                          fillOpacity={0.92}
                          stroke="#facc15"
                          strokeWidth={0.025}
                        />
                        <text
                          x={clamp(mx, 0.95, fieldL - 0.95)}
                          y={Math.max(0.2, my - 0.35)}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#fef08a"
                          fontSize={0.145}
                          fontFamily="monospace"
                          fontWeight={700}
                        >
                          {tr("Ímã 2cm ·", "Magnet 2cm ·")}{" "}{activeMagnetSnap.targetLabel ?? "Borda"}
                        </text>
                      </g>
                    );
                  })()}

                {/* Animated FRC Robot Silhouette */}
                {view !== "navgrid" && renderAnimatedRobot()}
              </svg>
            </div>

            {/* Bottom PathPlanner PreviewSeekbar & RuntimeTelemetry */}
            <div className="border-t border-[#22304a] bg-[#0f1624] px-4 py-2.5 space-y-2">
              {view === "navgrid" ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/80 border border-rose-300" />
                      {tr("Obstáculo bloqueado (", "Blocked obstacle (")}{navgridStats.blockedCount}/{navgridStats.totalCells})
                    </span>
                    <span className="text-slate-400">
                      {tr("Clique/arraste na arena para", "Click/drag on the arena to")}{" "}{paintNavgridMode === "block" ? "bloquear" : "liberar"}{" "}{tr("· Alt+Clique libera", "· Alt+Click frees")}
                    </span>
                  </div>
                  <span className="font-mono text-slate-300">
                    {navgridMatrix.cols}×{navgridMatrix.rows}{" "}{tr("células (", "cells (")}{navgridMatrix.nodeSizeMeters} m)
                  </span>
                </div>
              ) : (
                <>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant={simPlaying ? "secondary" : "primary"}
                    className="h-7 px-2.5 text-xs"
                    disabled={activeTotalTimeSec <= 0.05}
                    onClick={() => {
                      if (clampedSimTime >= activeTotalTimeSec - 0.02) {
                        setSimTimeSec(0);
                      }
                      setSimPlaying((p) => !p);
                    }}
                  >
                    {simPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    {simPlaying ? "Pausar" : tr("Simular", "Simulate")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    disabled={activeTotalTimeSec <= 0.05}
                    onClick={() => {
                      setSimTimeSec(0);
                      setSimPlaying(true);
                    }}
                    title={tr("Reiniciar", "Restart")}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </Button>
                </div>

                <div className="flex items-center rounded-md border border-[#22304a] bg-[#0b0f17] p-0.5 text-[10px] font-mono">
                  {([0.5, 1, 2] as const).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackSpeed(spd)}
                      className={`rounded px-1.5 py-0.5 cursor-pointer ${
                        playbackSpeed === spd ? "bg-[#142c4f] text-white" : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {spd}×
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 min-w-[160px] flex items-center">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0.1, activeTotalTimeSec)}
                    step={0.02}
                    value={clampedSimTime}
                    onChange={(e) => {
                      setSimPlaying(false);
                      setSimTimeSec(Number(e.target.value));
                    }}
                    className="w-full cursor-pointer accent-sky-400"
                  />
                </div>

                <span className="font-mono tabular-nums text-[11px] text-white shrink-0">
                  {clampedSimTime.toFixed(2)}s / {activeTotalTimeSec.toFixed(2)}s
                </span>

                {view === "routines" && (
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] shrink-0 border ${
                      activeTotalTimeSec > 15
                        ? "bg-rose-500/20 border-rose-500/50 text-rose-200"
                        : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    }`}
                  >
                    {activeTotalTimeSec <= 15
                      ? `15s OK (${(15 - activeTotalTimeSec).toFixed(1)}s folga)`
                      : `+${(activeTotalTimeSec - 15).toFixed(1)}s > 15s`}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 border-t border-[#1d2a42] pt-2">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    {tr("Início", "Start")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-sky-400" />
                    Waypoint
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-rose-500" />
                    {tr("Fim", "End")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-purple-400" />
                    {tr("Rotação", "Rotation")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-cyan-400" />
                    {tr("Mirar", "Aim")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-yellow-400" />
                    {tr("Evento", "Event")}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-slate-300">
                  {currentRobotState
                    ? `Pose${simAlliance === "Red" ? tr(" Vermelho", " Red") : ""} (${dispPt(currentRobotState).x.toFixed(2)}m, ${dispPt(
                        currentRobotState,
                      ).y.toFixed(2)}m, ${
                        // Wrap to [-180, 180) so the red +180° flip reads like the blue angle.
                        ((Math.round(radToDeg(dispAngleRad(currentRobotState.rotationRad))) % 360) + 540) % 360 - 180
                      }°) · ${currentRobotState.velMps.toFixed(2)} m/s · ${tr("Estado", "State")}: ${activeSuperRequest}${
                        pathTrajectory && view === "paths"
                          ? ` · ${pathTrajectory.totalDistanceM.toFixed(2)} m`
                          : ""
                      }`
                    : tr("Shift+Clique no campo adiciona waypoint · Alt+Arrastar quebra tangente", "Shift+Click on the field adds a waypoint · Alt+Drag breaks the tangent")}
                </span>
              </div>
                </>
              )}
            </div>
          </Card>

          {/* RIGHT (4 cols): PathPlanner Collapsible Tree Inspector */}
          <div className="xl:col-span-4 space-y-3">
            {view === "navgrid" ? (
              <>
                <TreeSection title={tr("Áreas de Passagem (REBUILT 2026)", "Passage Areas (REBUILT 2026)")} open onToggle={() => {}}>
                  <p className="text-[11px] text-slate-400">
                    {tr("Exclua áreas por onde o pathfinding", "Exclude areas the pathfinding")}{" "}<span className="font-mono">LocalADStarAK</span>{" "}{tr("não deve passar (rotas AD* em Teleop e", "must not cross (AD* routes in Teleop and")}{" "}<span className="font-mono">pathfindThenFollow</span>).
                  </p>
                  <div className="space-y-2">
                    <Field path="autonomous.navgrid.blockTrenches">
                      <label className="flex items-start gap-2 rounded-lg border border-[#22304a] bg-[#0b111c] p-2.5 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={Boolean(auto.navgrid?.blockTrenches)}
                          onChange={(e) =>
                            patchAuto((prev) => ({
                              ...prev,
                              navgrid: {
                                ...prev.navgrid,
                                blockTrenches: e.target.checked,
                                blockBumps: Boolean(prev.navgrid?.blockBumps),
                              },
                            }))
                          }
                        />
                        <span>{tr("Excluir Trenches (azul e vermelho) do pathfinding", "Exclude Trenches (blue and red) from pathfinding")}</span>
                      </label>
                    </Field>
                    <Field path="autonomous.navgrid.blockBumps">
                      <label className="flex items-start gap-2 rounded-lg border border-[#22304a] bg-[#0b111c] p-2.5 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={Boolean(auto.navgrid?.blockBumps)}
                          onChange={(e) =>
                            patchAuto((prev) => ({
                              ...prev,
                              navgrid: {
                                ...prev.navgrid,
                                blockTrenches: Boolean(prev.navgrid?.blockTrenches),
                                blockBumps: e.target.checked,
                              },
                            }))
                          }
                        />
                        <span>{tr("Excluir Bumps (rampas azul e vermelha) do pathfinding", "Exclude Bumps (blue and red ramps) from pathfinding")}</span>
                      </label>
                    </Field>
                  </div>
                  {auto.navgrid?.blockTrenches && auto.navgrid?.blockBumps && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                      {tr("Atenção: Trenches e Bumps bloqueados ao mesmo tempo fecham todas as passagens entre sua aliança e a zona neutra.", "Warning: blocking Trenches and Bumps at the same time closes every passage between your alliance and the neutral zone.")}
                    </div>
                  )}
                </TreeSection>

                <TreeSection title={tr("Resumo navgrid.json", "navgrid.json summary")} open onToggle={() => {}}>
                  <div className="space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                      <div className="rounded-lg border border-[#22304a] bg-[#0b111c] p-2">
                        <span className="block text-[10px] text-slate-400">{tr("Grade", "Grid")}</span>
                        <span className="text-white">
                          {navgridMatrix.cols} × {navgridMatrix.rows} ({navgridMatrix.nodeSizeMeters} m)
                        </span>
                      </div>
                      <div className="rounded-lg border border-[#22304a] bg-[#0b111c] p-2">
                        <span className="block text-[10px] text-slate-400">{tr("Bloqueadas", "Blocked")}</span>
                        <span className="text-rose-300">
                          {navgridStats.blockedCount}{" "}{tr("células (", "cells (")}{navgridStats.manualEdits}{" "}{tr("manuais)", "manual)")}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {tr("Obstáculos base (Hubs, Towers e zonas", "Base obstacles (Hubs, Towers and")}{" "}<span className="font-mono">forbidden</span>{tr(") já vêm marcados automaticamente.", " zones) are marked automatically.")}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full h-7 text-xs"
                      onClick={() => {
                        setSelectedFilePath("src/main/deploy/pathplanner/navgrid.json");
                        setView("config");
                      }}
                    >
                      <Grid3X3 className="h-3.5 w-3.5 text-sky-400" />
                      {tr("Ver navgrid.json gerado", "View generated navgrid.json")}
                    </Button>
                  </div>
                </TreeSection>
              </>
            ) : view === "paths" ? (
              !activePath ? (
                <Card className="bg-[#0f1624] border-[#22304a]">
                  <CardContent className="py-8 text-center space-y-3">
                    <Route className="h-7 w-7 text-sky-400 mx-auto" />
                    <p className="text-xs text-slate-300">
                      {tr("Nenhum arquivo", "No")}{" "}<span className="font-mono">.path</span>{" "}{tr("criado ainda.", "file created yet.")}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button size="sm" onClick={createNewPath}>
                        <Plus className="h-3.5 w-3.5" />
                        {tr("Criar Trajeto", "Create Path")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => applyTemplate(REBUILT_AUTO_TEMPLATES[2], "paths")}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                        {tr("2 Peças Trench 2026", "2 Piece Trench 2026")}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <>
                  {/* Waypoints Tree */}
                  <TreeSection
                    title="Waypoints (Bézier)"
                    count={activePath.waypoints.length}
                    open={openWpTree}
                    onToggle={() => setOpenWpTree((v) => !v)}
                    action={
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => updateActivePath((p) => reversePathDoc(p))}
                          title={tr("Inverter direção do trajeto", "Reverse path direction")}
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          {tr("Inverter", "Reverse")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => {
                            const last = activePath.waypoints[activePath.waypoints.length - 1];
                            updateActivePath((p) => ({
                              ...p,
                              waypoints: appendWaypoint(
                                p.waypoints,
                                {
                                  x: clamp(last.anchor.x + 1.4, 0.4, fieldL - 0.4),
                                  y: clamp(last.anchor.y, 0.4, fieldW - 0.4),
                                },
                                fieldL,
                                fieldW,
                              ),
                            }));
                            setSelectedWpIdx(activePath.waypoints.length);
                          }}
                        >
                          <Plus className="h-2.5 w-2.5" />
                          {tr("Ponto", "Point")}
                        </Button>
                      </div>
                    }
                  >
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                      {activePath.waypoints.map((wp, idx) => {
                        const isStart = idx === 0;
                        const isEnd = idx === activePath.waypoints.length - 1;
                        const isSel = idx === selectedWpIdx;
                        return (
                          <div
                            key={`wprow-${idx}`}
                            onClick={() => setSelectedWpIdx(idx)}
                            className={`rounded-lg border px-2.5 py-2 transition-colors cursor-pointer space-y-1.5 ${
                              isSel
                                ? "border-[#60a5fa] bg-[#142c4f]/50"
                                : "border-[#22304a] bg-[#0b111c] hover:border-slate-600"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                                <span
                                  className={`h-2 w-2 rounded-full ${
                                    isStart ? "bg-emerald-400" : isEnd ? "bg-rose-400" : "bg-sky-400"
                                  }`}
                                />
                                <span>
                                  {isStart ? "Start Point" : isEnd ? "End Point" : `Waypoint #${idx}`}
                                </span>
                              </div>
                              {activePath.waypoints.length > 2 && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-5 w-5"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateActivePath((p) => ({
                                      ...p,
                                      waypoints: removeWaypoint(p.waypoints, idx),
                                    }));
                                    setSelectedWpIdx(0);
                                  }}
                                >
                                  <Trash2 className="h-3 w-3 text-rose-400" />
                                </Button>
                              )}
                            </div>

                            <div className={`grid gap-1.5 ${(isStart || isEnd) && activeSimConfig.holonomic ? "grid-cols-3" : "grid-cols-2"}`}>
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[10px] text-slate-400 w-3.5">X</span>
                                <Input
                                  type="number"
                                  step="0.05"
                                  className="h-6 px-1.5 text-[11px] font-mono"
                                  value={wp.anchor.x}
                                  onChange={(e) => {
                                    const x = Number(e.target.value);
                                    if (!Number.isFinite(x)) return;
                                    updateActivePath((p) => ({
                                      ...p,
                                      waypoints: moveWaypointAnchor(
                                        p.waypoints,
                                        idx,
                                        { x, y: wp.anchor.y },
                                        fieldL,
                                        fieldW,
                                      ),
                                    }));
                                  }}
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="font-mono text-[10px] text-slate-400 w-3.5">Y</span>
                                <Input
                                  type="number"
                                  step="0.05"
                                  className="h-6 px-1.5 text-[11px] font-mono"
                                  value={wp.anchor.y}
                                  onChange={(e) => {
                                    const y = Number(e.target.value);
                                    if (!Number.isFinite(y)) return;
                                    updateActivePath((p) => ({
                                      ...p,
                                      waypoints: moveWaypointAnchor(
                                        p.waypoints,
                                        idx,
                                        { x: wp.anchor.x, y },
                                        fieldL,
                                        fieldW,
                                      ),
                                    }));
                                  }}
                                />
                              </div>
                              {(isStart || isEnd) && activeSimConfig.holonomic && (
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">R°</span>
                                  <Input
                                    type="number"
                                    step="5"
                                    className="h-6 px-1.5 text-[11px] font-mono"
                                    value={
                                      isStart
                                        ? (activePath.idealStartingState?.rotation ?? 0)
                                        : (activePath.goalEndState?.rotation ?? 0)
                                    }
                                    onChange={(e) => {
                                      const rot = Number(e.target.value);
                                      if (!Number.isFinite(rot)) return;
                                      updateActivePath((p) =>
                                        isStart
                                          ? {
                                              ...p,
                                              idealStartingState: {
                                                velocity: p.idealStartingState?.velocity ?? 0,
                                                rotation: rot,
                                              },
                                            }
                                          : {
                                              ...p,
                                              goalEndState: {
                                                velocity: p.goalEndState?.velocity ?? 0,
                                                rotation: rot,
                                              },
                                            },
                                      );
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                            {isSel && (
                              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                <Link2 className="h-3 w-3 text-teal-300 shrink-0" />
                                <Input
                                  list="pp-linked-names"
                                  placeholder={tr("Ponto ligado (nome)", "Linked point (name)")}
                                  title={tr("Waypoints com o mesmo nome em outros trajetos se movem juntos (linkedName do PathPlanner)", "Waypoints with the same name in other paths move together (PathPlanner linkedName)")}
                                  className="h-6 px-1.5 text-[11px] font-mono"
                                  value={wp.linkedName ?? ""}
                                  onChange={(e) => {
                                    const name = e.target.value.trim() || null;
                                    const existing = name
                                      ? paths
                                          .filter((p) => p.id !== activePath.id)
                                          .flatMap((p) => p.waypoints)
                                          .find((w) => w.linkedName === name)
                                      : undefined;
                                    updateActivePath((p) => {
                                      const renamed = p.waypoints.map((w, i) =>
                                        i === idx ? { ...w, linkedName: name } : w,
                                      );
                                      return {
                                        ...p,
                                        // Joining an existing link snaps here, so the others don't jump.
                                        waypoints: existing
                                          ? moveWaypointAnchor(renamed, idx, existing.anchor, fieldL, fieldW)
                                          : renamed,
                                      };
                                    });
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <datalist id="pp-linked-names">
                        {linkedNames.map((n) => (
                          <option key={n} value={n} />
                        ))}
                      </datalist>
                    </div>
                  </TreeSection>

                  {/* Rotation Targets Tree */}
                  <TreeSection
                    title="Rotation Targets"
                    count={activePath.rotationTargets.length}
                    open={openRotTree}
                    onToggle={() => setOpenRotTree((v) => !v)}
                    action={
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => {
                          const id = `rt-${Date.now().toString(36)}`;
                          const pos = round2((activePath.waypoints.length - 1) * 0.5);
                          updateActivePath((p) => ({
                            ...p,
                            rotationTargets: [
                              ...p.rotationTargets,
                              { id, waypointRelativePos: pos, rotationDegrees: 0 },
                            ],
                          }));
                          setSelectedRotId(id);
                          setOpenRotTree(true);
                        }}
                      >
                        <Plus className="h-2.5 w-2.5" />
                        {tr("Alvo Rot.", "Rot. Target")}
                      </Button>
                    }
                  >
                    {activePath.rotationTargets.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        {tr("Nenhum alvo de rotação intermediário (apenas ângulo inicial e final).", "No intermediate rotation targets (start and end angle only).")}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activePath.rotationTargets.map((rt, idx) => (
                          <div
                            key={rt.id}
                            onClick={() => setSelectedRotId(rt.id)}
                            className={`rounded-lg border p-2 space-y-1.5 cursor-pointer ${
                              rt.id === selectedRotId
                                ? "border-purple-400 bg-purple-950/30"
                                : "border-[#22304a] bg-[#0b111c]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-purple-200">
                                {tr("Rotação #", "Rotation #")}{idx + 1} · {rt.rotationDegrees}°
                              </span>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-5 w-5"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateActivePath((p) => ({
                                    ...p,
                                    rotationTargets: p.rotationTargets.filter((x) => x.id !== rt.id),
                                  }));
                                }}
                              >
                                <Trash2 className="h-3 w-3 text-rose-400" />
                              </Button>
                            </div>
                            <div className="grid grid-cols-12 gap-2 items-center">
                              <span className="col-span-3 font-mono text-[10px] text-slate-400">
                                Pos {rt.waypointRelativePos.toFixed(2)}
                              </span>
                              <input
                                type="range"
                                min={0.05}
                                max={Math.max(0.2, activePath.waypoints.length - 1.05)}
                                step={0.05}
                                value={rt.waypointRelativePos}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  updateActivePath((p) => ({
                                    ...p,
                                    rotationTargets: p.rotationTargets.map((x) =>
                                      x.id === rt.id ? { ...x, waypointRelativePos: v } : x,
                                    ),
                                  }));
                                }}
                                className="col-span-5 accent-purple-400"
                              />
                              <Input
                                type="number"
                                step="5"
                                className="col-span-4 h-6 px-1.5 text-[11px] font-mono"
                                value={rt.rotationDegrees}
                                onChange={(e) => {
                                  const deg = Number(e.target.value);
                                  if (!Number.isFinite(deg)) return;
                                  updateActivePath((p) => ({
                                    ...p,
                                    rotationTargets: p.rotationTargets.map((x) =>
                                      x.id === rt.id ? { ...x, rotationDegrees: deg } : x,
                                    ),
                                  }));
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </TreeSection>

                  {/* Constraint Zones Tree (per-range speed/accel limits, PathPlanner constraintZones) */}
                  <TreeSection
                    title={tr("Zonas de Limite (Constraint Zones)", "Constraint Zones")}
                    count={(activePath.constraintZones ?? []).length}
                    open={openConstraintTree}
                    onToggle={() => setOpenConstraintTree((v) => !v)}
                    action={
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => {
                          const id = `cz-${Date.now().toString(36)}`;
                          const maxPos = Math.max(0.2, activePath.waypoints.length - 1);
                          const g = activeSimConfig;
                          const newZone: PathConstraintZone = {
                            id,
                            name: `Devagar ${(activePath.constraintZones ?? []).length + 1}`,
                            minWaypointRelativePos: round2(maxPos * 0.25),
                            maxWaypointRelativePos: round2(maxPos * 0.75),
                            constraints: {
                              maxVelocity: round2(Math.max(0.5, g.maxVel * 0.5)),
                              maxAcceleration: round2(Math.max(0.5, g.maxAccel * 0.5)),
                              maxAngularVelocity: Math.round(radToDeg(g.maxAngVel)),
                              maxAngularAcceleration: Math.round(radToDeg(g.maxAngAccel)),
                            },
                          };
                          updateActivePath((p) => ({
                            ...p,
                            constraintZones: [...(p.constraintZones ?? []), newZone],
                          }));
                          setSelectedConstraintId(id);
                          setOpenConstraintTree(true);
                        }}
                      >
                        <Plus className="h-2.5 w-2.5" />
                        {tr("Limite", "Limit")}
                      </Button>
                    }
                  >
                    {(activePath.constraintZones ?? []).length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        {tr("Nenhum trecho com limite próprio. Use para ir mais devagar perto de obstáculos ou ao coletar.", "No section has its own limit. Use it to slow down near obstacles or while intaking.")}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {(activePath.constraintZones ?? []).map((cz) => {
                          const maxPos = Math.max(0.2, activePath.waypoints.length - 1);
                          const patchZone = (patch: (z: PathConstraintZone) => PathConstraintZone) =>
                            updateActivePath((p) => ({
                              ...p,
                              constraintZones: (p.constraintZones ?? []).map((z) =>
                                z.id === cz.id ? patch(z) : z,
                              ),
                            }));
                          return (
                            <div
                              key={cz.id}
                              onClick={() => setSelectedConstraintId(cz.id)}
                              className={`rounded-lg border p-2 space-y-1.5 cursor-pointer ${
                                cz.id === selectedConstraintId
                                  ? "border-orange-400 bg-orange-950/30"
                                  : "border-[#22304a] bg-[#0b111c]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <Input
                                  className="h-6 px-1.5 text-[11px] font-semibold text-orange-200"
                                  value={cz.name}
                                  onChange={(e) =>
                                    patchZone((z) => ({ ...z, name: e.target.value || z.name }))
                                  }
                                />
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-5 w-5 shrink-0"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateActivePath((p) => ({
                                      ...p,
                                      constraintZones: (p.constraintZones ?? []).filter((z) => z.id !== cz.id),
                                    }));
                                  }}
                                >
                                  <Trash2 className="h-3 w-3 text-rose-400" />
                                </Button>
                              </div>
                              <div className="grid grid-cols-12 gap-1.5 items-center text-[10px] font-mono text-slate-400">
                                <span className="col-span-3">{tr("De", "From")}{" "}{cz.minWaypointRelativePos.toFixed(2)}</span>
                                <input
                                  type="range"
                                  min={0}
                                  max={maxPos}
                                  step={0.05}
                                  value={cz.minWaypointRelativePos}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    patchZone((z) => ({
                                      ...z,
                                      minWaypointRelativePos: round2(Math.min(v, z.maxWaypointRelativePos)),
                                    }));
                                  }}
                                  className="col-span-9 accent-orange-400"
                                />
                                <span className="col-span-3">{tr("Até", "To")}{" "}{cz.maxWaypointRelativePos.toFixed(2)}</span>
                                <input
                                  type="range"
                                  min={0}
                                  max={maxPos}
                                  step={0.05}
                                  value={cz.maxWaypointRelativePos}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    patchZone((z) => ({
                                      ...z,
                                      maxWaypointRelativePos: round2(Math.max(v, z.minWaypointRelativePos)),
                                    }));
                                  }}
                                  className="col-span-9 accent-orange-400"
                                />
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <label className="text-[10px] font-mono text-slate-400">
                                  Vel (m/s)
                                  <Input
                                    type="number"
                                    step="0.1"
                                    min={0.1}
                                    className="h-6 px-1.5 text-[11px] font-mono"
                                    value={cz.constraints.maxVelocity}
                                    onChange={(e) => {
                                      const v = Number(e.target.value);
                                      if (!Number.isFinite(v) || v <= 0) return;
                                      patchZone((z) => ({ ...z, constraints: { ...z.constraints, maxVelocity: v } }));
                                    }}
                                  />
                                </label>
                                <label className="text-[10px] font-mono text-slate-400">
                                  Accel (m/s²)
                                  <Input
                                    type="number"
                                    step="0.1"
                                    min={0.1}
                                    className="h-6 px-1.5 text-[11px] font-mono"
                                    value={cz.constraints.maxAcceleration}
                                    onChange={(e) => {
                                      const v = Number(e.target.value);
                                      if (!Number.isFinite(v) || v <= 0) return;
                                      patchZone((z) => ({
                                        ...z,
                                        constraints: { ...z.constraints, maxAcceleration: v },
                                      }));
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TreeSection>

                  {/* Point-Towards Zones Tree (Aim continuously while driving) */}
                  <TreeSection
                    title={tr("Mirar no Ponto (Point Towards)", "Point Towards")}
                    count={(activePath.pointTowardsZones ?? []).length}
                    open={openPointTowardsTree}
                    onToggle={() => setOpenPointTowardsTree((v) => !v)}
                    action={
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => {
                            const id = `ptz-${Date.now().toString(36)}`;
                            const hubX = round2((landmarks.blueHub.x1 + landmarks.blueHub.x2) / 2);
                            const hubY = round2((landmarks.blueHub.y1 + landmarks.blueHub.y2) / 2);
                            const newZone: PathPointTowardsZone = {
                              id,
                              name: "Mirar Hub",
                              fieldPosition: { x: hubX, y: hubY },
                              minWaypointRelativePos: 0,
                              maxWaypointRelativePos: round2(Math.max(0.5, activePath.waypoints.length - 1)),
                              rotationOffsetDegrees: 0,
                            };
                            updateActivePath((p) => ({
                              ...p,
                              pointTowardsZones: [...(p.pointTowardsZones ?? []), newZone],
                            }));
                            setSelectedPointTowardsId(id);
                            setOpenPointTowardsTree(true);
                          }}
                        >
                          <Crosshair className="h-2.5 w-2.5 text-cyan-400" />
                          + Hub
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[10px]"
                          onClick={() => {
                            const id = `ptz-${Date.now().toString(36)}`;
                            const newZone: PathPointTowardsZone = {
                              id,
                              name: tr(`Alvo ${(activePath.pointTowardsZones ?? []).length + 1}`, `Target ${(activePath.pointTowardsZones ?? []).length + 1}`),
                              fieldPosition: {
                                x: round2(landmarks.centerX),
                                y: round2(fieldW * 0.5),
                              },
                              minWaypointRelativePos: 0,
                              maxWaypointRelativePos: round2(Math.max(0.5, activePath.waypoints.length - 1)),
                              rotationOffsetDegrees: 0,
                            };
                            updateActivePath((p) => ({
                              ...p,
                              pointTowardsZones: [...(p.pointTowardsZones ?? []), newZone],
                            }));
                            setSelectedPointTowardsId(id);
                            setOpenPointTowardsTree(true);
                          }}
                        >
                          <Plus className="h-2.5 w-2.5" />
                          {tr("Ponto", "Point")}
                        </Button>
                      </div>
                    }
                  >
                    {(activePath.pointTowardsZones ?? []).length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        {tr("Mantenha a frente (ou costas) do robô apontada para um ponto fixo do campo enquanto dirige (ex.: Hub).", "Keep the robot front (or back) pointed at a fixed field point while driving (e.g. Hub).")}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {(activePath.pointTowardsZones ?? []).map((pz) => {
                          const maxSpline = Math.max(0.2, activePath.waypoints.length - 1);
                          const updateZone = (patch: Partial<PathPointTowardsZone>) =>
                            updateActivePath((p) => ({
                              ...p,
                              pointTowardsZones: (p.pointTowardsZones ?? []).map((z) =>
                                z.id === pz.id ? { ...z, ...patch } : z,
                              ),
                            }));
                          return (
                            <div
                              key={pz.id}
                              onClick={() => setSelectedPointTowardsId(pz.id)}
                              className={`rounded-lg border p-2 space-y-2 cursor-pointer ${
                                pz.id === selectedPointTowardsId
                                  ? "border-cyan-400 bg-cyan-950/25"
                                  : "border-[#22304a] bg-[#0b111c]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <Input
                                  className="h-6 px-2 text-[11px] font-mono flex-1"
                                  value={pz.name}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => updateZone({ name: e.target.value })}
                                />
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-1.5 text-[10px]"
                                  title={tr("Apontar para Blue Hub", "Point at Blue Hub")}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateZone({
                                      name: "Mirar Hub",
                                      fieldPosition: {
                                        x: round2((landmarks.blueHub.x1 + landmarks.blueHub.x2) / 2),
                                        y: round2((landmarks.blueHub.y1 + landmarks.blueHub.y2) / 2),
                                      },
                                    });
                                  }}
                                >
                                  Hub
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-1.5 text-[10px]"
                                  title={tr("Alternar Frente (0°) / Costas (180°)", "Toggle Front (0°) / Back (180°)")}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const nextOff = (pz.rotationOffsetDegrees ?? 0) === 180 ? 0 : 180;
                                    updateZone({ rotationOffsetDegrees: nextOff });
                                  }}
                                >
                                  {(pz.rotationOffsetDegrees ?? 0) === 180 ? "Costas" : "Frente"}
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-5 w-5"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateActivePath((p) => ({
                                      ...p,
                                      pointTowardsZones: (p.pointTowardsZones ?? []).filter(
                                        (x) => x.id !== pz.id,
                                      ),
                                    }));
                                  }}
                                >
                                  <Trash2 className="h-3 w-3 text-rose-400" />
                                </Button>
                              </div>

                              <div className="grid grid-cols-3 gap-1.5">
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">X</span>
                                  <Input
                                    type="number"
                                    step="0.1"
                                    className="h-6 px-1.5 text-[11px] font-mono"
                                    value={pz.fieldPosition.x}
                                    onChange={(e) => {
                                      const x = Number(e.target.value);
                                      if (!Number.isFinite(x)) return;
                                      updateZone({
                                        fieldPosition: { ...pz.fieldPosition, x: round2(clamp(x, 0, fieldL)) },
                                      });
                                    }}
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">Y</span>
                                  <Input
                                    type="number"
                                    step="0.1"
                                    className="h-6 px-1.5 text-[11px] font-mono"
                                    value={pz.fieldPosition.y}
                                    onChange={(e) => {
                                      const y = Number(e.target.value);
                                      if (!Number.isFinite(y)) return;
                                      updateZone({
                                        fieldPosition: { ...pz.fieldPosition, y: round2(clamp(y, 0, fieldW)) },
                                      });
                                    }}
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">Off°</span>
                                  <Input
                                    type="number"
                                    step="15"
                                    className="h-6 px-1.5 text-[11px] font-mono"
                                    value={pz.rotationOffsetDegrees ?? 0}
                                    onChange={(e) => {
                                      const deg = Number(e.target.value);
                                      if (!Number.isFinite(deg)) return;
                                      updateZone({ rotationOffsetDegrees: deg });
                                    }}
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-12 gap-1.5 items-center text-[10px] font-mono text-slate-400">
                                <span className="col-span-3">Ini {pz.minWaypointRelativePos.toFixed(2)}</span>
                                <input
                                  type="range"
                                  min={0}
                                  max={maxSpline}
                                  step={0.05}
                                  value={pz.minWaypointRelativePos}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    updateZone({
                                      minWaypointRelativePos: Math.min(v, pz.maxWaypointRelativePos),
                                    });
                                  }}
                                  className="col-span-3 accent-cyan-400"
                                />
                                <span className="col-span-3 text-right">{tr("Fim", "End")}{" "}{pz.maxWaypointRelativePos.toFixed(2)}</span>
                                <input
                                  type="range"
                                  min={0}
                                  max={maxSpline}
                                  step={0.05}
                                  value={pz.maxWaypointRelativePos}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    updateZone({
                                      maxWaypointRelativePos: Math.max(v, pz.minWaypointRelativePos),
                                    });
                                  }}
                                  className="col-span-3 accent-cyan-400"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TreeSection>

                  {/* Event Markers Tree */}
                  <TreeSection
                    title="Event Markers"
                    count={activePath.eventMarkers.length}
                    open={openMarkerTree}
                    onToggle={() => setOpenMarkerTree((v) => !v)}
                    action={
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => {
                          const defaultReq = superRequests[0];
                          const defaultCmd = defaultReq ?? "IntakeOn";
                          const id = `em-${Date.now().toString(36)}`;
                          const newMarker: PathEventMarker = {
                            id,
                            name: defaultCmd,
                            commandName: defaultCmd,
                            waypointRelativePos: round2((activePath.waypoints.length - 1) * 0.5),
                            ...(defaultReq
                              ? { request: defaultReq, waitForGoal: false, timeoutSec: 2.5 }
                              : {}),
                          };
                          updateActivePathAndCommands((p, cmds) => {
                            const hasCmd = cmds.some((c) => c.name.trim() === defaultCmd);
                            const nextCmds =
                              !hasCmd && defaultReq
                                ? [
                                    ...cmds,
                                    {
                                      id: `nc-${Date.now().toString(36)}`,
                                      name: defaultCmd,
                                      request: defaultReq,
                                      waitForGoal: false,
                                      timeoutSec: 2.5,
                                    },
                                  ]
                                : cmds;
                            return {
                              path: { ...p, eventMarkers: [...p.eventMarkers, newMarker] },
                              namedCommands: nextCmds,
                            };
                          });
                          setSelectedMarkerId(id);
                          setOpenMarkerTree(true);
                        }}
                      >
                        <Plus className="h-2.5 w-2.5" />
                        {tr("Evento", "Event")}
                      </Button>
                    }
                  >
                    {activePath.eventMarkers.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        {tr("Dispare", "Fire a")}{" "}<span className="font-mono">RobotRequest</span>{" "}{tr("da SuperStructure em pontos ou trechos da curva.", "from the SuperStructure at points or sections of the curve.")}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {activePath.eventMarkers.map((em) => {
                          const maxSpline = Math.max(0.2, activePath.waypoints.length - 1);
                          const hasZoneEnd = typeof em.endWaypointRelativePos === "number";
                          const linkedCmd = mappedByName.get(em.commandName.trim());
                          const effectiveReq = em.request ?? linkedCmd?.request ?? "";
                          const timing = pathTrajectory?.markerEvents.find((ev) => ev.id === em.id);
                          const reqColor = effectiveReq
                            ? (requestColorMap.get(effectiveReq) ?? "#facc15")
                            : "#eab308";

                          const syncMarkerAndCommand = (
                            markerPatch: Partial<PathEventMarker>,
                            nextReqVal?: string,
                            syncTimeout?: { waitForGoal?: boolean; timeoutSec?: number },
                          ) => {
                            updateActivePathAndCommands((p, cmds) => {
                              const prevMarker = p.eventMarkers.find((x) => x.id === em.id);
                              const updatedMarker: PathEventMarker = { ...em, ...markerPatch };
                              const nextMarkers = p.eventMarkers.map((x) =>
                                x.id === em.id ? updatedMarker : x,
                              );
                              const targetCmdName = updatedMarker.commandName.trim();
                              const targetReq = (
                                nextReqVal !== undefined ? nextReqVal : updatedMarker.request ?? ""
                              ).trim();
                              if (!targetCmdName || !targetReq) {
                                return { path: { ...p, eventMarkers: nextMarkers }, namedCommands: cmds };
                              }
                              const oldName = prevMarker?.commandName.trim();
                              const idxByNew = cmds.findIndex((c) => c.name.trim() === targetCmdName);
                              const idxByOld =
                                idxByNew === -1 && oldName
                                  ? cmds.findIndex((c) => c.name.trim() === oldName)
                                  : -1;
                              const nextCmdObj: AutoNamedCommand = {
                                id:
                                  idxByNew >= 0
                                    ? cmds[idxByNew].id
                                    : idxByOld >= 0
                                      ? cmds[idxByOld].id
                                      : `nc-${Date.now().toString(36)}`,
                                name: targetCmdName,
                                request: targetReq,
                                waitForGoal:
                                  syncTimeout?.waitForGoal ??
                                  updatedMarker.waitForGoal ??
                                  (idxByNew >= 0 ? cmds[idxByNew].waitForGoal : false),
                                timeoutSec:
                                  syncTimeout?.timeoutSec ??
                                  updatedMarker.timeoutSec ??
                                  (idxByNew >= 0 ? cmds[idxByNew].timeoutSec : 2.5),
                              };
                              let nextCmds: AutoNamedCommand[];
                              if (idxByNew >= 0) {
                                nextCmds = cmds.map((c, idx) => (idx === idxByNew ? nextCmdObj : c));
                              } else if (idxByOld >= 0) {
                                nextCmds = cmds.map((c, idx) => (idx === idxByOld ? nextCmdObj : c));
                              } else {
                                nextCmds = [...cmds, nextCmdObj];
                              }
                              return {
                                path: { ...p, eventMarkers: nextMarkers },
                                namedCommands: nextCmds,
                              };
                            });
                          };

                          return (
                            <div
                              key={em.id}
                              onClick={() => setSelectedMarkerId(em.id)}
                              className={`rounded-lg border p-2 space-y-2 cursor-pointer ${
                                em.id === selectedMarkerId
                                  ? "border-yellow-400 bg-yellow-950/25"
                                  : "border-[#22304a] bg-[#0b111c]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-semibold text-yellow-200 flex items-center gap-1.5 min-w-0">
                                  <span
                                    className="h-2.5 w-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: reqColor }}
                                  />
                                  <span className="truncate">
                                    {hasZoneEnd
                                      ? `Trecho ${em.waypointRelativePos.toFixed(2)} → ${em.endWaypointRelativePos!.toFixed(2)}`
                                      : `Pos ${em.waypointRelativePos.toFixed(2)}`}
                                    {timing
                                      ? ` · ${timing.timeSec.toFixed(2)}s${
                                          timing.endTimeSec !== undefined
                                            ? `→${timing.endTimeSec.toFixed(2)}s`
                                            : ""
                                        }`
                                      : ""}
                                  </span>
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <label
                                    className="flex items-center gap-1 text-[10px] text-slate-300 cursor-pointer"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={hasZoneEnd}
                                      onChange={(e) => {
                                        const isZoned = e.target.checked;
                                        const autoBase = effectiveReq || em.commandName.trim();
                                        const nextCmd =
                                          effectiveReq &&
                                          (em.commandName === effectiveReq ||
                                            em.commandName === `${effectiveReq}_ZONE`)
                                            ? isZoned
                                              ? `${effectiveReq}_ZONE`
                                              : effectiveReq
                                            : autoBase;
                                        syncMarkerAndCommand(
                                          {
                                            endWaypointRelativePos: isZoned
                                              ? round2(Math.min(maxSpline, em.waypointRelativePos + 0.35))
                                              : null,
                                            commandName: nextCmd,
                                            name: nextCmd,
                                            ...(isZoned ? { waitForGoal: false } : {}),
                                          },
                                          effectiveReq,
                                          isZoned ? { waitForGoal: false } : undefined,
                                        );
                                      }}
                                    />
                                    {tr("Trecho", "Section")}
                                  </label>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-5 w-5"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateActivePath((p) => ({
                                        ...p,
                                        eventMarkers: p.eventMarkers.filter((x) => x.id !== em.id),
                                      }));
                                    }}
                                  >
                                    <Trash2 className="h-3 w-3 text-rose-400" />
                                  </Button>
                                </div>
                              </div>

                              <div className="space-y-1">
                                <input
                                  type="range"
                                  min={0}
                                  max={maxSpline}
                                  step={0.05}
                                  value={em.waypointRelativePos}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    updateActivePath((p) => ({
                                      ...p,
                                      eventMarkers: p.eventMarkers.map((x) =>
                                        x.id === em.id
                                          ? {
                                              ...x,
                                              waypointRelativePos: v,
                                              ...(typeof x.endWaypointRelativePos === "number" &&
                                              x.endWaypointRelativePos < v
                                                ? { endWaypointRelativePos: v }
                                                : {}),
                                            }
                                          : x,
                                      ),
                                    }));
                                  }}
                                  className="w-full accent-yellow-400"
                                />
                                {hasZoneEnd && (
                                  <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                                    <span className="shrink-0">{tr("Fim", "End")}{" "}{em.endWaypointRelativePos!.toFixed(2)}</span>
                                    <input
                                      type="range"
                                      min={em.waypointRelativePos}
                                      max={maxSpline}
                                      step={0.05}
                                      value={em.endWaypointRelativePos!}
                                      onChange={(e) => {
                                        const v = Number(e.target.value);
                                        updateActivePath((p) => ({
                                          ...p,
                                          eventMarkers: p.eventMarkers.map((x) =>
                                            x.id === em.id ? { ...x, endWaypointRelativePos: v } : x,
                                          ),
                                        }));
                                      }}
                                      className="flex-1 accent-amber-400"
                                    />
                                  </div>
                                )}
                              </div>

                              <div className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                                    {tr("Pedir ação", "Request action")}
                                  </span>
                                  <select
                                    value={effectiveReq}
                                    onChange={(e) => {
                                      const req = e.target.value;
                                      if (!req) {
                                        updateActivePath((p) => ({
                                          ...p,
                                          eventMarkers: p.eventMarkers.map((x) =>
                                            x.id === em.id ? { ...x, request: undefined } : x,
                                          ),
                                        }));
                                        return;
                                      }
                                      const prevAutoName = effectiveReq
                                        ? hasZoneEnd
                                          ? `${effectiveReq}_ZONE`
                                          : effectiveReq
                                        : "";
                                      const shouldRename =
                                        !em.commandName.trim() ||
                                        em.commandName === prevAutoName ||
                                        em.commandName === effectiveReq ||
                                        superRequests.includes(em.commandName) ||
                                        em.commandName.endsWith("_ZONE");
                                      const derivedName = hasZoneEnd ? `${req}_ZONE` : req;
                                      const nextName = shouldRename ? derivedName : em.commandName;
                                      syncMarkerAndCommand(
                                        {
                                          request: req,
                                          commandName: nextName,
                                          name: nextName,
                                        },
                                        req,
                                      );
                                    }}
                                    className="flex-1 h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-[11px] font-mono text-emerald-200"
                                  >
                                    <option value="">(Manual / NamedCommand)</option>
                                    {superRequests.map((req) => (
                                      <option key={req} value={req}>
                                        {req}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                {effectiveReq && (
                                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300 pt-0.5">
                                    <label
                                      className={`flex items-center gap-1.5 ${
                                        hasZoneEnd ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                                      }`}
                                      title={
                                        hasZoneEnd
                                          ? tr("Em marcadores de trecho o PathPlanner cancela o comando ao sair da faixa", "On section markers, PathPlanner cancels the command when leaving the range")
                                          : tr("Esperar subsistemas chegarem ao alvo antes de seguir", "Wait for subsystems to reach their goal before continuing")
                                      }
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={hasZoneEnd}
                                        checked={
                                          hasZoneEnd
                                            ? false
                                            : (em.waitForGoal ?? linkedCmd?.waitForGoal ?? false)
                                        }
                                        onChange={(e) =>
                                          syncMarkerAndCommand(
                                            { waitForGoal: e.target.checked },
                                            effectiveReq,
                                            { waitForGoal: e.target.checked },
                                          )
                                        }
                                      />
                                      {hasZoneEnd ? tr("Retorna ao sair do trecho", "Reverts when leaving the section") : "Esperar atGoal"}
                                    </label>
                                    {!hasZoneEnd && (
                                      <div className="flex items-center gap-1 font-mono">
                                        <span className="text-slate-400">Max (s)</span>
                                        <Input
                                          type="number"
                                          step="0.5"
                                          min={0.2}
                                          max={15}
                                          className="h-5 w-14 px-1 text-[10px] font-mono"
                                          value={em.timeoutSec ?? linkedCmd?.timeoutSec ?? 2.5}
                                          onChange={(e) => {
                                            const t = clamp(Number(e.target.value) || 0.2, 0.2, 15);
                                            syncMarkerAndCommand(
                                              { timeoutSec: t },
                                              effectiveReq,
                                              { timeoutSec: t },
                                            );
                                          }}
                                        />
                                      </div>
                                    )}
                                  </div>
                                )}

                                <details open={!effectiveReq} className="pt-0.5">
                                  <summary className="text-[10px] font-mono text-slate-400 cursor-pointer hover:text-slate-200">
                                    {tr("Avançado · Comando:", "Advanced · Command:")}{" "}{em.commandName || "(vazio)"}
                                  </summary>
                                  <div className="flex items-center gap-1.5 mt-1.5">
                                    <Input
                                      className="h-6 px-2 text-[11px] font-mono flex-1"
                                      value={em.commandName}
                                      placeholder="NamedCommand"
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        syncMarkerAndCommand({ commandName: val, name: val });
                                      }}
                                    />
                                    {auto.namedCommands.length > 0 && (
                                      <select
                                        value={em.commandName}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          const match = auto.namedCommands.find((c) => c.name === val);
                                          updateActivePath((p) => ({
                                            ...p,
                                            eventMarkers: p.eventMarkers.map((x) =>
                                              x.id === em.id
                                                ? {
                                                    ...x,
                                                    commandName: val,
                                                    name: val,
                                                    ...(match
                                                      ? {
                                                          request: match.request,
                                                          waitForGoal: hasZoneEnd
                                                            ? false
                                                            : match.waitForGoal,
                                                          timeoutSec: match.timeoutSec,
                                                        }
                                                      : {}),
                                                  }
                                                : x,
                                            ),
                                          }));
                                        }}
                                        className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-[10px] font-mono text-slate-200 max-w-[120px]"
                                      >
                                        {!auto.namedCommands.some((c) => c.name === em.commandName) && (
                                          <option value={em.commandName}>{em.commandName}</option>
                                        )}
                                        {auto.namedCommands.map((c) => (
                                          <option key={c.id} value={c.name}>
                                            {c.name}
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                </details>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TreeSection>

                  {/* End States & Constraints Tree */}
                  <TreeSection
                    title={tr("Estados, Limites & Arquivo", "States, Limits & File")}
                    open={openLimitsTree}
                    onToggle={() => setOpenLimitsTree((v) => !v)}
                  >
                    <div className="space-y-2.5 text-xs">
                      <div>
                        <label className="block text-[10px] font-mono text-slate-400 mb-1">
                          {tr("Nome do arquivo (.path)", "File name (.path)")}
                        </label>
                        <Input
                          className="h-7 text-xs font-mono"
                          value={activePath.name}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            updateActivePath((p) => ({ ...p, name: nextName }));
                          }}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 mb-1">
                            Start Rot (°)
                          </label>
                          <Input
                            type="number"
                            step="5"
                            className="h-7 text-xs font-mono"
                            value={activePath.idealStartingState?.rotation ?? 0}
                            onChange={(e) => {
                              const rot = Number(e.target.value);
                              if (!Number.isFinite(rot)) return;
                              updateActivePath((p) => ({
                                ...p,
                                idealStartingState: {
                                  velocity: p.idealStartingState?.velocity ?? 0,
                                  rotation: rot,
                                },
                              }));
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 mb-1">
                            Goal End Rot (°)
                          </label>
                          <Input
                            type="number"
                            step="5"
                            className="h-7 text-xs font-mono"
                            value={activePath.goalEndState?.rotation ?? 0}
                            onChange={(e) => {
                              const rot = Number(e.target.value);
                              if (!Number.isFinite(rot)) return;
                              updateActivePath((p) => ({
                                ...p,
                                goalEndState: {
                                  velocity: p.goalEndState?.velocity ?? 0,
                                  rotation: rot,
                                },
                              }));
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 mb-1">
                            Start Vel (m/s)
                          </label>
                          <Input
                            type="number"
                            step="0.2"
                            min={0}
                            className="h-7 text-xs font-mono"
                            value={activePath.idealStartingState?.velocity ?? 0}
                            onChange={(e) => {
                              const vel = Math.max(0, Number(e.target.value) || 0);
                              updateActivePath((p) => ({
                                ...p,
                                idealStartingState: {
                                  velocity: vel,
                                  rotation: p.idealStartingState?.rotation ?? 0,
                                },
                              }));
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-slate-400 mb-1">
                            Goal End Vel (m/s)
                          </label>
                          <Input
                            type="number"
                            step="0.2"
                            min={0}
                            className="h-7 text-xs font-mono"
                            value={activePath.goalEndState?.velocity ?? 0}
                            onChange={(e) => {
                              const vel = Math.max(0, Number(e.target.value) || 0);
                              updateActivePath((p) => ({
                                ...p,
                                goalEndState: {
                                  velocity: vel,
                                  rotation: p.goalEndState?.rotation ?? 0,
                                },
                              }));
                            }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <label className="flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={activePath.useDefaultConstraints !== false}
                            onChange={(e) =>
                              updateActivePath((p) => ({
                                ...p,
                                useDefaultConstraints: e.target.checked,
                              }))
                            }
                          />
                          {tr("Usar limites padrão do Drivetrain", "Use Drivetrain default limits")}
                        </label>
                        <label className="flex items-center gap-1.5 text-[11px] text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activePath.reversed)}
                            onChange={(e) =>
                              updateActivePath((p) => ({ ...p, reversed: e.target.checked }))
                            }
                          />
                          {tr("Ré", "Reversed")}
                        </label>
                      </div>

                      {activePath.useDefaultConstraints === false && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>
                            <label className="block text-[10px] font-mono text-slate-400 mb-1">
                              Max Vel (m/s)
                            </label>
                            <Input
                              type="number"
                              step="0.2"
                              min={0.5}
                              className="h-7 text-xs font-mono"
                              value={activePath.globalConstraints?.maxVelocity ?? 3.5}
                              onChange={(e) => {
                                const v = Math.max(0.5, Number(e.target.value) || 0.5);
                                updateActivePath((p) => ({
                                  ...p,
                                  globalConstraints: {
                                    maxVelocity: v,
                                    maxAcceleration: p.globalConstraints?.maxAcceleration ?? 3.0,
                                    maxAngularVelocity:
                                      p.globalConstraints?.maxAngularVelocity ?? 540,
                                    maxAngularAcceleration:
                                      p.globalConstraints?.maxAngularAcceleration ?? 720,
                                  },
                                }));
                              }}
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-mono text-slate-400 mb-1">
                              Max Accel (m/s²)
                            </label>
                            <Input
                              type="number"
                              step="0.2"
                              min={0.5}
                              className="h-7 text-xs font-mono"
                              value={activePath.globalConstraints?.maxAcceleration ?? 3.0}
                              onChange={(e) => {
                                const a = Math.max(0.5, Number(e.target.value) || 0.5);
                                updateActivePath((p) => ({
                                  ...p,
                                  globalConstraints: {
                                    maxVelocity: p.globalConstraints?.maxVelocity ?? 3.5,
                                    maxAcceleration: a,
                                    maxAngularVelocity:
                                      p.globalConstraints?.maxAngularVelocity ?? 540,
                                    maxAngularAcceleration:
                                      p.globalConstraints?.maxAngularAcceleration ?? 720,
                                  },
                                }));
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#22304a]">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={duplicateActivePath}
                        >
                          <Copy className="h-3 w-3" />
                          {tr("Duplicar", "Duplicate")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs text-rose-300 border-rose-500/40"
                          onClick={deleteActivePath}
                        >
                          <Trash2 className="h-3 w-3" />
                          {tr("Excluir", "Delete")}
                        </Button>
                      </div>
                    </div>
                  </TreeSection>
                </>
              )
            ) : (
              /* ---------- ROUTINES TREE INSPECTOR ---------- */
              <>
                <TreeSection
                  title={tr("Modelos REBUILT 2026", "REBUILT 2026 Templates")}
                  open
                  onToggle={() => {}}
                >
                  <div className="grid grid-cols-1 gap-1.5">
                    {REBUILT_AUTO_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#22304a] bg-[#0b111c] px-2.5 py-2 text-left hover:border-[#60a5fa] cursor-pointer transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold text-white truncate">
                            {tpl.title[locale]}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">
                            {tpl.description[locale]}
                          </p>
                        </div>
                        <Plus className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      </button>
                    ))}
                  </div>
                </TreeSection>

                {activeRoutine && (
                  <>
                    <TreeSection
                      title={tr("Sequência (.auto Sequential)", "Sequence (.auto Sequential)")}
                      count={activeSteps.length}
                      open
                      onToggle={() => {}}
                      action={
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 px-1.5 text-[10px]"
                            onClick={() => {
                              const firstPath = paths[0];
                              updateRoutineSteps(activeRoutine.id, (prev) => [
                                ...prev,
                                {
                                  id: `st-${Date.now().toString(36)}`,
                                  kind: "path",
                                  pathName: firstPath?.name ?? `Path_${prev.length + 1}`,
                                  durationSec: 2.2,
                                  startX: firstPath?.waypoints[0]?.anchor.x ?? 2.0,
                                  startY: firstPath?.waypoints[0]?.anchor.y ?? 4.0,
                                  endX:
                                    firstPath?.waypoints[firstPath.waypoints.length - 1]?.anchor.x ??
                                    4.0,
                                  endY:
                                    firstPath?.waypoints[firstPath.waypoints.length - 1]?.anchor.y ??
                                    4.0,
                                },
                              ]);
                            }}
                          >
                            {tr("+ Trajeto", "+ Path")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 px-1.5 text-[10px]"
                            onClick={() =>
                              updateRoutineSteps(activeRoutine.id, (prev) => [
                                ...prev,
                                {
                                  id: `st-${Date.now().toString(36)}`,
                                  kind: "named",
                                  commandName: auto.namedCommands[0]?.name ?? "IntakeOn",
                                  durationSec: 1.0,
                                },
                              ])
                            }
                          >
                            + Cmd
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-6 px-1.5 text-[10px]"
                            onClick={() =>
                              updateRoutineSteps(activeRoutine.id, (prev) => [
                                ...prev,
                                {
                                  id: `st-${Date.now().toString(36)}`,
                                  kind: "wait",
                                  seconds: 0.5,
                                },
                              ])
                            }
                          >
                            {tr("+ Espera", "+ Wait")}
                          </Button>
                        </div>
                      }
                    >
                      {activeSteps.length === 0 ? (
                        <p className="text-[11px] text-slate-400">
                          {tr("Adicione trajetos", "Add paths")}{" "}<span className="font-mono">.path</span>{tr(", NamedCommands ou esperas em ordem.", ", NamedCommands or waits in order.")}
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                          {activeSteps.map((step, idx) => (
                            <div
                              key={step.id}
                              className="rounded-lg border border-[#22304a] bg-[#0b111c] px-2.5 py-2 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] font-semibold text-slate-300 flex items-center gap-1">
                                  #{idx + 1} ·{" "}
                                  {step.kind === "path" ? (
                                    <span className="text-sky-300 flex items-center gap-1">
                                      <Route className="h-3 w-3" />{" "}{tr("Trajeto", "Path")}
                                    </span>
                                  ) : step.kind === "named" ? (
                                    <span className="text-amber-300 flex items-center gap-1">
                                      <Zap className="h-3 w-3" />{" "}{tr("Comando", "Command")}
                                    </span>
                                  ) : (
                                    <span className="text-slate-300 flex items-center gap-1">
                                      <Timer className="h-3 w-3" />{" "}{tr("Espera", "Wait")}
                                    </span>
                                  )}
                                </span>
                                <div className="flex items-center gap-0.5">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-5 w-5"
                                    disabled={idx === 0}
                                    onClick={() =>
                                      updateRoutineSteps(activeRoutine.id, (prev) => {
                                        const arr = [...prev];
                                        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                                        return arr;
                                      })
                                    }
                                  >
                                    <ArrowUp className="h-2.5 w-2.5" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-5 w-5"
                                    disabled={idx === activeSteps.length - 1}
                                    onClick={() =>
                                      updateRoutineSteps(activeRoutine.id, (prev) => {
                                        const arr = [...prev];
                                        [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                                        return arr;
                                      })
                                    }
                                  >
                                    <ArrowDown className="h-2.5 w-2.5" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-5 w-5"
                                    onClick={() =>
                                      updateRoutineSteps(activeRoutine.id, (prev) =>
                                        prev.filter((s) => s.id !== step.id),
                                      )
                                    }
                                  >
                                    <Trash2 className="h-3 w-3 text-rose-400" />
                                  </Button>
                                </div>
                              </div>

                              {step.kind === "path" ? (
                                <div className="flex items-center gap-1.5">
                                  {paths.length > 0 ? (
                                    <select
                                      value={step.pathName}
                                      onChange={(e) => {
                                        const chosen = paths.find((p) => p.name === e.target.value);
                                        updateRoutineSteps(activeRoutine.id, (prev) =>
                                          prev.map((s) =>
                                            s.id === step.id
                                              ? {
                                                  ...step,
                                                  pathName: e.target.value,
                                                  startX: chosen?.waypoints[0]?.anchor.x ?? step.startX,
                                                  startY: chosen?.waypoints[0]?.anchor.y ?? step.startY,
                                                  endX:
                                                    chosen?.waypoints[chosen.waypoints.length - 1]
                                                      ?.anchor.x ?? step.endX,
                                                  endY:
                                                    chosen?.waypoints[chosen.waypoints.length - 1]
                                                      ?.anchor.y ?? step.endY,
                                                }
                                              : s,
                                          ),
                                        );
                                      }}
                                      className="flex-1 h-7 rounded border border-[#22304a] bg-[#0f1624] px-2 text-xs font-mono text-white"
                                    >
                                      {!paths.some((p) => p.name === step.pathName) && (
                                        <option value={step.pathName}>{step.pathName}</option>
                                      )}
                                      {paths.map((p) => (
                                        <option key={p.id} value={p.name}>
                                          {p.name}.path
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <Input
                                      className="h-7 text-xs font-mono flex-1"
                                      value={step.pathName}
                                      onChange={(e) =>
                                        updateRoutineSteps(activeRoutine.id, (prev) =>
                                          prev.map((s) =>
                                            s.id === step.id
                                              ? { ...step, pathName: e.target.value }
                                              : s,
                                          ),
                                        )
                                      }
                                    />
                                  )}
                                </div>
                              ) : step.kind === "named" ? (
                                <div className="grid grid-cols-12 gap-1.5">
                                  <Input
                                    className="col-span-8 h-7 text-xs font-mono"
                                    value={step.commandName}
                                    onChange={(e) =>
                                      updateRoutineSteps(activeRoutine.id, (prev) =>
                                        prev.map((s) =>
                                          s.id === step.id
                                            ? { ...step, commandName: e.target.value }
                                            : s,
                                        ),
                                      )
                                    }
                                  />
                                  <Input
                                    type="number"
                                    step="0.2"
                                    min={0.1}
                                    className="col-span-4 h-7 text-xs font-mono"
                                    value={step.durationSec}
                                    onChange={(e) =>
                                      updateRoutineSteps(activeRoutine.id, (prev) =>
                                        prev.map((s) =>
                                          s.id === step.id
                                            ? {
                                                ...step,
                                                durationSec: Math.max(0.1, Number(e.target.value) || 0.1),
                                              }
                                            : s,
                                        ),
                                      )
                                    }
                                  />
                                </div>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-slate-400">{tr("Duração (s):", "Duration (s):")}</span>
                                  <Input
                                    type="number"
                                    step="0.1"
                                    min={0.1}
                                    className="h-7 w-24 text-xs font-mono"
                                    value={step.seconds}
                                    onChange={(e) =>
                                      updateRoutineSteps(activeRoutine.id, (prev) =>
                                        prev.map((s) =>
                                          s.id === step.id
                                            ? {
                                                ...step,
                                                seconds: Math.max(0.1, Number(e.target.value) || 0.1),
                                              }
                                            : s,
                                        ),
                                      )
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </TreeSection>

                    {isHolonomicDt && activeRoutine.source === "pathplanner" && (
                      <TreeSection
                        title={tr("Mirar em um ponto (Auto inteiro)", "Aim at a point (whole Auto)")}
                        open={Boolean(activeRoutine.aimTarget?.enabled)}
                        onToggle={() =>
                          patchAuto((prev) => ({
                            ...prev,
                            routines: prev.routines.map((r) =>
                              r.id === activeRoutine.id
                                ? {
                                    ...r,
                                    aimTarget: {
                                      x:
                                        r.aimTarget?.x ??
                                        round2((landmarks.blueHub.x1 + landmarks.blueHub.x2) / 2),
                                      y:
                                        r.aimTarget?.y ??
                                        round2((landmarks.blueHub.y1 + landmarks.blueHub.y2) / 2),
                                      label: r.aimTarget?.label ?? "Hub",
                                      rotationOffsetDegrees: r.aimTarget?.rotationOffsetDegrees ?? 0,
                                      stepIds: r.aimTarget?.stepIds,
                                      enabled: !r.aimTarget?.enabled,
                                    },
                                  }
                                : r,
                            ),
                          }))
                        }
                      >
                        {(() => {
                          const aim = activeRoutine.aimTarget;
                          const pathSteps = activeSteps.filter((s) => s.kind === "path");
                          const hubX = round2((landmarks.blueHub.x1 + landmarks.blueHub.x2) / 2);
                          const hubY = round2((landmarks.blueHub.y1 + landmarks.blueHub.y2) / 2);
                          const updateAim = (patch: Partial<NonNullable<AutoRoutine["aimTarget"]>>) =>
                            patchAuto((prev) => ({
                              ...prev,
                              routines: prev.routines.map((r) =>
                                r.id === activeRoutine.id
                                  ? {
                                      ...r,
                                      aimTarget: {
                                        enabled: r.aimTarget?.enabled ?? false,
                                        x: r.aimTarget?.x ?? hubX,
                                        y: r.aimTarget?.y ?? hubY,
                                        label: r.aimTarget?.label ?? "Hub",
                                        rotationOffsetDegrees:
                                          r.aimTarget?.rotationOffsetDegrees ?? 0,
                                        stepIds: r.aimTarget?.stepIds,
                                        ...patch,
                                      },
                                    }
                                  : r,
                              ),
                            }));
                          const selectedStepIds = new Set(
                            aim?.stepIds && aim.stepIds.length > 0
                              ? aim.stepIds
                              : pathSteps.map((s) => s.id),
                          );
                          return (
                            <div className="space-y-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(aim?.enabled)}
                                    onChange={(e) => updateAim({ enabled: e.target.checked })}
                                  />
                                  <span>{tr("Manter mira durante o autônomo", "Keep aiming during auto")}</span>
                                </label>
                                <div className="flex items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() =>
                                      updateAim({
                                        enabled: true,
                                        x: hubX,
                                        y: hubY,
                                        label: "Hub",
                                      })
                                    }
                                  >
                                    <Crosshair className="h-2.5 w-2.5 text-cyan-400" />
                                    Hub
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant={pickRoutineAimMode ? "primary" : "outline"}
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() => setPickRoutineAimMode((v) => !v)}
                                  >
                                    {pickRoutineAimMode ? tr("Clique no campo...", "Click the field...") : tr("Clicar no campo", "Click the field")}
                                  </Button>
                                </div>
                              </div>

                              {aim?.enabled && (
                                <>
                                  <div className="grid grid-cols-3 gap-1.5">
                                    <div className="flex items-center gap-1">
                                      <span className="font-mono text-[10px] text-slate-400">X</span>
                                      <Input
                                        type="number"
                                        step="0.1"
                                        className="h-6 px-1.5 text-[11px] font-mono"
                                        value={aim.x}
                                        onChange={(e) => {
                                          const x = Number(e.target.value);
                                          if (Number.isFinite(x)) {
                                            updateAim({ x: round2(clamp(x, 0, fieldL)) });
                                          }
                                        }}
                                      />
                                    </div>
                                    <div className="flex items-center gap-1">
                                      <span className="font-mono text-[10px] text-slate-400">Y</span>
                                      <Input
                                        type="number"
                                        step="0.1"
                                        className="h-6 px-1.5 text-[11px] font-mono"
                                        value={aim.y}
                                        onChange={(e) => {
                                          const y = Number(e.target.value);
                                          if (Number.isFinite(y)) {
                                            updateAim({ y: round2(clamp(y, 0, fieldW)) });
                                          }
                                        }}
                                      />
                                    </div>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-6 px-2 text-[10px]"
                                      onClick={() =>
                                        updateAim({
                                          rotationOffsetDegrees:
                                            (aim.rotationOffsetDegrees ?? 0) === 180 ? 0 : 180,
                                        })
                                      }
                                    >
                                      {(aim.rotationOffsetDegrees ?? 0) === 180 ? "Costas" : "Frente"}
                                    </Button>
                                  </div>

                                  {pathSteps.length > 0 && (
                                    <div className="space-y-1 rounded-lg border border-[#22304a] bg-[#0b111c] p-2">
                                      <span className="block font-mono text-[10px] text-slate-400">
                                        {tr("Passos com mira ativa:", "Steps with aim active:")}
                                      </span>
                                      <div className="flex flex-wrap gap-2 pt-0.5">
                                        {pathSteps.map((ps) => {
                                          const checked = selectedStepIds.has(ps.id);
                                          return (
                                            <label
                                              key={`aim-st-${ps.id}`}
                                              className="flex items-center gap-1 text-[10px] font-mono text-slate-200 cursor-pointer"
                                            >
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={(e) => {
                                                  const nextSet = new Set(selectedStepIds);
                                                  if (e.target.checked) nextSet.add(ps.id);
                                                  else if (nextSet.size > 1) nextSet.delete(ps.id);
                                                  const nextArr = pathSteps
                                                    .filter((x) => nextSet.has(x.id))
                                                    .map((x) => x.id);
                                                  updateAim({
                                                    stepIds:
                                                      nextArr.length === pathSteps.length
                                                        ? undefined
                                                        : nextArr,
                                                  });
                                                }}
                                              />
                                              {ps.kind === "path" ? ps.pathName : ps.id}
                                            </label>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })()}
                      </TreeSection>
                    )}

                    <TreeSection
                      title={tr("AutoEngine & Arquivo", "AutoEngine & File")}
                      open
                      onToggle={() => {}}
                    >
                      <div className="space-y-2.5">
                        <Field path={`autonomous.routines.${activeRoutine.id}.name`} label={tr("Nome no Dashboard", "Dashboard name")}>
                          <Input
                            className="h-7 text-xs"
                            value={activeRoutine.name}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                routines: prev.routines.map((x) =>
                                  x.id === activeRoutine.id ? { ...x, name: e.target.value } : x,
                                ),
                              }))
                            }
                          />
                        </Field>
                        <div className="grid grid-cols-2 gap-2">
                          <Field
                            path={`autonomous.routines.${activeRoutine.id}.fileName`}
                            label={tr("Arquivo (sem ext.)", "File (no ext.)")}
                          >
                            <Input
                              className="h-7 text-xs font-mono"
                              value={activeRoutine.fileName}
                              onChange={(e) =>
                                patchAuto((prev) => ({
                                  ...prev,
                                  routines: prev.routines.map((x) =>
                                    x.id === activeRoutine.id
                                      ? { ...x, fileName: e.target.value }
                                      : x,
                                  ),
                                }))
                              }
                            />
                          </Field>
                          <Field path={`autonomous.routines.${activeRoutine.id}.source`} label={tr("Formato", "Format")}>
                            <Select
                              className="h-7 text-xs"
                              value={activeRoutine.source}
                              onChange={(e) =>
                                patchAuto((prev) => ({
                                  ...prev,
                                  routines: prev.routines.map((x) =>
                                    x.id === activeRoutine.id
                                      ? { ...x, source: e.target.value as AutoRoutineSource }
                                      : x,
                                  ),
                                }))
                              }
                            >
                              <option value="pathplanner">.auto</option>
                              <option value="choreo">.traj</option>
                            </Select>
                          </Field>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <Button
                            size="sm"
                            variant={auto.defaultAutoId === activeRoutine.id ? "secondary" : "outline"}
                            className="h-7 px-2.5 text-xs"
                            onClick={() =>
                              patchAuto((prev) => ({ ...prev, defaultAutoId: activeRoutine.id }))
                            }
                          >
                            <Flag className="h-3 w-3" />
                            {auto.defaultAutoId === activeRoutine.id
                              ? tr("Rotina Padrão", "Default Routine")
                              : tr("Definir Padrão", "Set Default")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs text-rose-300 border-rose-500/40"
                            onClick={() =>
                              patchAuto((prev) => ({
                                ...prev,
                                routines: prev.routines.filter((x) => x.id !== activeRoutine.id),
                                defaultAutoId:
                                  prev.defaultAutoId === activeRoutine.id
                                    ? undefined
                                    : prev.defaultAutoId,
                              }))
                            }
                          >
                            <Trash2 className="h-3 w-3" />
                            {tr("Excluir", "Delete")}
                          </Button>
                        </div>
                      </div>
                    </TreeSection>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        /* ==================== CONFIG & CÓDIGO VIEW ==================== */
        <div className="space-y-4">
          <div
            data-tour="autonomous-editor"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#22304a] bg-[#0f1624] p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={handleScanLocalFolder} disabled={scanning}>
                <FolderSearch className="h-3.5 w-3.5" />
                {scanning ? "Lendo pasta..." : "Ler pasta conectada"}
              </Button>
              <input
                ref={importInputRef}
                type="file"
                multiple
                accept=".auto,.path,.traj"
                className="hidden"
                onChange={handleImportFiles}
              />
              <Button size="sm" variant="outline" onClick={() => importInputRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" />
                {tr("Importar .path / .auto / .traj", "Import .path / .auto / .traj")}
              </Button>
              <Button size="sm" variant="outline" onClick={generateCommandsFromSuperStructure}>
                <Wand2 className="h-3.5 w-3.5 text-sky-400" />
                {tr("Gerar NamedCommands da SuperStructure", "Generate NamedCommands from SuperStructure")}
              </Button>
            </div>
            {scanStatus && (
              <span
                className={`text-xs font-mono ${
                  scanStatus.tone === "ok" ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {scanStatus.text}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* NamedCommands & AutoBuilder / PID / AutoEngine */}
            <div className="xl:col-span-7 space-y-4">
              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Link2 className="h-4 w-4 text-sky-400" />
                    NamedCommands → SuperStructure ({auto.namedCommands.length})
                    {tabIssues.commands > 0 && (
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                        {tabIssues.commands}{" "}{tr("alerta(s)", "warning(s)")}
                      </span>
                    )}
                  </CardTitle>
                  <Button size="sm" onClick={() => addNamedCommand()}>
                    <Plus className="h-3.5 w-3.5" />
                    {tr("Novo Comando", "New Command")}
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {unmappedDiscovered.length > 0 && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-amber-200">
                        {tr("Não mapeados (", "Unmapped (")}{unmappedDiscovered.length}):{" "}
                        <span className="font-mono">{unmappedDiscovered.join(", ")}</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {unmappedDiscovered.map((name) => (
                          <Button
                            key={name}
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => addNamedCommand(name)}
                          >
                            {tr("+ Ligar", "+ Link")}{" "}{name}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  {auto.namedCommands.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      {tr("Nenhum NamedCommand configurado ainda.", "No NamedCommands configured yet.")}
                    </p>
                  ) : (
                    auto.namedCommands.map((cmd) => (
                      <div
                        key={cmd.id}
                        className="rounded-xl border border-[#22304a] bg-[#0f1624] p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                          <div className="md:col-span-4">
                            <Field path={`autonomous.namedCommands.${cmd.id}.name`} label="NamedCommand">
                              <Input
                                value={cmd.name}
                                onChange={(e) =>
                                  patchAuto((prev) => ({
                                    ...prev,
                                    namedCommands: prev.namedCommands.map((x) =>
                                      x.id === cmd.id ? { ...x, name: e.target.value } : x,
                                    ),
                                  }))
                                }
                              />
                            </Field>
                          </div>
                          <div className="md:col-span-4">
                            <Field
                              path={`autonomous.namedCommands.${cmd.id}.request`}
                              label="RobotRequest"
                            >
                              <Select
                                value={cmd.request}
                                onChange={(e) =>
                                  patchAuto((prev) => ({
                                    ...prev,
                                    namedCommands: prev.namedCommands.map((x) =>
                                      x.id === cmd.id ? { ...x, request: e.target.value } : x,
                                    ),
                                  }))
                                }
                              >
                                {!superRequests.includes(cmd.request) && (
                                  <option value={cmd.request}>{cmd.request}{" "}{tr("(faltando)", "(missing)")}</option>
                                )}
                                {superRequests.map((req) => (
                                  <option key={req} value={req}>
                                    {req}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                          </div>
                          <div className="md:col-span-3">
                            <Field
                              path={`autonomous.namedCommands.${cmd.id}.timeoutSec`}
                              label="Timeout (s)"
                            >
                              <Input
                                type="number"
                                step="0.1"
                                min="0.2"
                                max="15"
                                value={cmd.timeoutSec}
                                onChange={(e) =>
                                  patchAuto((prev) => ({
                                    ...prev,
                                    namedCommands: prev.namedCommands.map((x) =>
                                      x.id === cmd.id
                                        ? { ...x, timeoutSec: Number(e.target.value) || 0.2 }
                                        : x,
                                    ),
                                  }))
                                }
                              />
                            </Field>
                          </div>
                          <div className="md:col-span-1 flex justify-end">
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() =>
                                patchAuto((prev) => ({
                                  ...prev,
                                  namedCommands: prev.namedCommands.filter((x) => x.id !== cmd.id),
                                }))
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                            </Button>
                          </div>
                        </div>

                        <Field path={`autonomous.namedCommands.${cmd.id}.waitForGoal`}>
                          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cmd.waitForGoal}
                              onChange={(e) =>
                                patchAuto((prev) => ({
                                  ...prev,
                                  namedCommands: prev.namedCommands.map((x) =>
                                    x.id === cmd.id ? { ...x, waitForGoal: e.target.checked } : x,
                                  ),
                                }))
                              }
                            />
                            {tr("Esperar SuperStructure atingir alvo (atGoal) antes de seguir para o próximo passo", "Wait for the SuperStructure to reach its goal (atGoal) before the next step")}
                          </label>
                        </Field>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Sliders className="h-4 w-4 text-sky-400" />
                    {tr("AutoEngine, PIDs & Exportação", "AutoEngine, PIDs & Export")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <Field path="autonomous.chooserName" label={tr("Chave AutoEngine", "AutoEngine key")}>
                      <Input
                        value={auto.chooserName}
                        onChange={(e) =>
                          patchAuto((prev) => ({ ...prev, chooserName: e.target.value }))
                        }
                      />
                    </Field>
                    <Field path="autonomous.chooserSlots" label={tr("Slots sequenciais (1–5)", "Sequential slots (1–5)")}>
                      <Input
                        type="number"
                        min={1}
                        max={5}
                        value={auto.chooserSlots}
                        onChange={(e) =>
                          patchAuto((prev) => ({
                            ...prev,
                            chooserSlots: Math.min(5, Math.max(1, Number(e.target.value) || 1)),
                          }))
                        }
                      />
                    </Field>
                    <Field path="autonomous.defaultAutoId" label={tr("Rotina Padrão", "Default Routine")}>
                      <Select
                        value={auto.defaultAutoId ?? ""}
                        onChange={(e) =>
                          patchAuto((prev) => ({
                            ...prev,
                            defaultAutoId: e.target.value || undefined,
                          }))
                        }
                      >
                        <option value="">{tr("(None / Parado)", "(None / Idle)")}</option>
                        {auto.routines.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-[#22304a] bg-[#0f1624] p-3 space-y-2.5">
                      <span className="font-mono text-xs font-semibold text-white">
                        Translation PID (X / Y)
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        <Field path="autonomous.translationPid.kP" label="kP">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            value={auto.translationPid.kP}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                translationPid: {
                                  ...prev.translationPid,
                                  kP: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                        <Field path="autonomous.translationPid.kI" label="kI">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            value={auto.translationPid.kI}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                translationPid: {
                                  ...prev.translationPid,
                                  kI: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                        <Field path="autonomous.translationPid.kD" label="kD">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            value={auto.translationPid.kD}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                translationPid: {
                                  ...prev.translationPid,
                                  kD: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#22304a] bg-[#0f1624] p-3 space-y-2.5">
                      <span className="font-mono text-xs font-semibold text-white">
                        Rotation PID (Heading)
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        <Field path="autonomous.rotationPid.kP" label="kP">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            value={auto.rotationPid.kP}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                rotationPid: {
                                  ...prev.rotationPid,
                                  kP: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                        <Field path="autonomous.rotationPid.kI" label="kI">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            value={auto.rotationPid.kI}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                rotationPid: {
                                  ...prev.rotationPid,
                                  kI: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                        <Field path="autonomous.rotationPid.kD" label="kD">
                          <Input
                            type="number"
                            step="0.1"
                            min="0"
                            value={auto.rotationPid.kD}
                            onChange={(e) =>
                              patchAuto((prev) => ({
                                ...prev,
                                rotationPid: {
                                  ...prev.rotationPid,
                                  kD: Number(e.target.value) || 0,
                                },
                              }))
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <Field path="autonomous.generateSettingsJson">
                      <label className="flex items-start gap-2 rounded-xl border border-[#22304a] bg-[#0f1624] p-3 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={auto.generateSettingsJson !== false}
                          onChange={(e) =>
                            patchAuto((prev) => ({ ...prev, generateSettingsJson: e.target.checked }))
                          }
                        />
                        <span>{tr("Gerar settings.json calibrado", "Generate calibrated settings.json")}</span>
                      </label>
                    </Field>
                    <Field path="autonomous.useLocalADStarAK">
                      <label className="flex items-start gap-2 rounded-xl border border-[#22304a] bg-[#0f1624] p-3 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={auto.useLocalADStarAK}
                          onChange={(e) =>
                            patchAuto((prev) => ({ ...prev, useLocalADStarAK: e.target.checked }))
                          }
                        />
                        <span>{tr("Usar LocalADStarAK", "Use LocalADStarAK")}</span>
                      </label>
                    </Field>
                    <Field path="autonomous.keepAutomationsInAuto">
                      <label className="flex items-start gap-2 rounded-xl border border-[#22304a] bg-[#0f1624] p-3 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={auto.keepAutomationsInAuto}
                          onChange={(e) =>
                            patchAuto((prev) => ({
                              ...prev,
                              keepAutomationsInAuto: e.target.checked,
                            }))
                          }
                        />
                        <span>{tr("Manter sensores/zonas no Auto", "Keep sensors/zones in Auto")}</span>
                      </label>
                    </Field>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Right: Multi-File Code & JSON Preview */}
            <Card className="xl:col-span-5 overflow-hidden">
              <CardHeader className="border-b border-[#22304a] py-3">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Code2 className="h-4 w-4 text-sky-400" />
                  {tr("Arquivos Gerados (", "Generated Files (")}{autoGeneratedFiles.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {autoGeneratedFiles.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    {tr("Ative o Drivetrain e Autônomos para gerar AutonomousSetup.java, settings.json, .path e .auto.", "Enable the Drivetrain and Autos to generate AutonomousSetup.java, settings.json, .path and .auto.")}
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5 border-b border-[#22304a] bg-[#0f1624] px-3 py-2">
                      {autoGeneratedFiles.map((file) => {
                        const shortName = file.path.split("/").pop() ?? file.path;
                        const active = activeViewerFile?.path === file.path;
                        return (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => setSelectedFilePath(file.path)}
                            className={`rounded-md border px-2 py-1 font-mono text-[10px] cursor-pointer transition-colors ${
                              active
                                ? "border-[#60a5fa] bg-[#142c4f] text-white"
                                : "border-[#22304a] bg-[#0b111c] text-slate-400 hover:text-white"
                            }`}
                          >
                            {shortName}
                          </button>
                        );
                      })}
                    </div>
                    {activeViewerFile && (
                      <div className="h-[460px]">
                        <CodeViewer
                          filePath={activeViewerFile.path}
                          content={activeViewerFile.content}
                        />
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
