"use client";

import "@xyflow/react/dist/style.css";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as m from "motion/react-m";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Panel,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodeDrag,
  type OnNodesChange,
} from "@xyflow/react";
import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Blocks,
  Cog,
  Compass,
  Copy,
  Cpu,
  FastForward,
  Gamepad2,
  Gauge,
  GripVertical,
  Layers,
  LayoutGrid,
  Lightbulb,
  Plus,
  Radar,
  RotateCw,
  SlidersHorizontal,
  Target,
  Trash2,
  Workflow,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ResizableSplit } from "@/components/ui/resizable-split";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Hint } from "@/components/ui/hint";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import { UnitInput } from "@/components/ui/unit-input";
import { useProject } from "@/context/project-context";
import { toPackageSegment } from "@/lib/generator/java-utils";
import { getSubsystemTheme } from "@/lib/subsystem-theme";
import {
  getMotorVendorMeta,
  getPrimaryMotorAction,
  isLedSubsystem,
  isMotorSubsystem,
  isPwmMotorVendor,
  MAX_FOLLOWERS,
  MOTOR_VENDOR_GROUPS,
  MOTOR_VENDOR_META,
  type MotorSubsystemConfig,
  type MotorVendor,
  type SensorConfig,
  type SensorType,
  type SubsystemAction,
  type SubsystemConfig,
  type SubsystemType,
} from "@/lib/schema/ciprix-project";
import { cn } from "@/lib/utils";
import { CodeViewer } from "./code-viewer";
import { collectUsedCanIds } from "@/lib/presets/skeleton";
import { DrivetrainPanel } from "./drivetrain-panel";
import { DrivetrainPickerDialog } from "./drivetrain-picker-dialog";

const VALID_TYPES = new Set<SubsystemType>([
  "roller",
  "shooter",
  "arm",
  "elevator",
  "climber",
  "turret",
  "wrist",
  "indexer",
  "hood",
  "leds",
  "generic",
]);

function SubsystemIcon({
  type,
  className,
}: {
  type: SubsystemType;
  className?: string;
}) {
  switch (type) {
    case "shooter":
      return <Target className={className} />;
    case "arm":
      return <Compass className={className} />;
    case "elevator":
      return <ArrowUpDown className={className} />;
    case "climber":
      return <Anchor className={className} />;
    case "turret":
      return <RotateCw className={className} />;
    case "wrist":
      return <SlidersHorizontal className={className} />;
    case "indexer":
      return <FastForward className={className} />;
    case "hood":
      return <Gauge className={className} />;
    case "leds":
      return <Lightbulb className={className} />;
    case "generic":
      return <Cpu className={className} />;
    case "roller":
    default:
      return <Cog className={className} />;
  }
}

function formatSetpoint(action: SubsystemAction | undefined): {
  label: string;
  barPct: number;
  activeDir: number;
} {
  if (!action || action.type === "stop") {
    return { label: "0%", barPct: 0, activeDir: 0 };
  }
  switch (action.type) {
    case "percentOutput": {
      const pct = Math.round(action.value * 100);
      return {
        label: pct > 0 ? `+${pct}%` : `${pct}%`,
        barPct: Math.abs(action.value) * 100,
        activeDir: action.value,
      };
    }
    case "velocityRpm":
      return {
        label: `${Math.round(action.value)} RPM`,
        barPct: Math.min(100, (Math.abs(action.value) / 6000) * 100),
        activeDir: action.value,
      };
    case "positionDeg":
      return {
        label: `${action.value}°`,
        barPct: Math.min(100, (Math.abs(action.value) / 120) * 100),
        activeDir: action.value === 0 ? 0 : 1,
      };
    case "positionRot":
      return {
        label: `${action.value} rot`,
        barPct: Math.min(100, (Math.abs(action.value) / 10) * 100),
        activeDir: action.value === 0 ? 0 : 1,
      };
    case "smartPositionDeg":
      return {
        label: `${action.value}° SM`,
        barPct: Math.min(100, (Math.abs(action.value) / 180) * 100),
        activeDir: action.value === 0 ? 0 : 1,
      };
    case "smartPositionRot":
      return {
        label: `${action.value} rot SM`,
        barPct: Math.min(100, (Math.abs(action.value) / 20) * 100),
        activeDir: action.value === 0 ? 0 : 1,
      };
  }
}

type XboxNodeData = {
  buttons: { label: string; request: string }[];
  simRequest: string;
  onSimulate: (req: string) => void;
  onOpenControls: () => void;
};

type SuperNodeData = {
  requests: string[];
  simRequest: string;
  activeRobotState: string;
  onSimulate: (req: string) => void;
  onOpenStates: () => void;
};

type SubsystemNodeData = {
  subsystem: SubsystemConfig;
  activeRequest: string;
  activeStateName: string;
  setpointLabel: string;
  barPct: number;
  activeDir: number;
  selected: boolean;
  errorCount: number;
  onSelect: (id: string) => void;
};

function XboxFlowNode({ data }: NodeProps<Node<XboxNodeData>>) {
  const { tr } = useProject();
  return (
    <div className="w-[230px] overflow-hidden rounded-lg border border-line-hover bg-surface text-left shadow-lg">
      <div className="flex items-center justify-between border-b border-hairline bg-accent/75 px-3 py-2">
        <span className="flex items-center gap-1.5 font-headline text-[13px] font-semibold text-white">
          <Gamepad2 className="h-3.5 w-3.5 text-accent-fg" />
          Xbox 0 / 1
        </span>
        <button
          type="button"
          onClick={data.onOpenControls}
          className="font-mono text-[11px] text-accent-fg hover:text-white cursor-pointer"
        >
          {tr("editar", "edit")}
        </button>
      </div>
      <div className="p-3 flex flex-wrap gap-1.5">
        {data.buttons.length === 0 ? (
          <span className="font-mono text-[11px] text-slate-400">{tr("sem botões", "no buttons")}</span>
        ) : (
          data.buttons.map((b) => (
            <button
              key={b.label + b.request}
              type="button"
              onClick={() => data.onSimulate(b.request)}
              className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-all cursor-pointer ${
                data.simRequest === b.request
                  ? "border-accent-bright bg-accent text-white shadow-[0_0_12px_-3px_rgba(59,130,246,0.65)]"
                  : "border-line-strong bg-void text-slate-300 hover:text-white"
              }`}
            >
              {b.label} → {b.request}
            </button>
          ))
        )}
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function SuperNode({ data }: NodeProps<Node<SuperNodeData>>) {
  const { tr } = useProject();
  return (
    <div className="w-[245px] overflow-hidden rounded-lg border border-accent-border bg-surface text-left shadow-lg">
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center justify-between border-b border-hairline bg-accent/90 px-3 py-2">
        <span className="flex items-center gap-1.5 font-headline text-[13px] font-semibold text-white">
          <Layers className="h-3.5 w-3.5 text-accent-fg" />
          SuperStructure
        </span>
        <button
          type="button"
          onClick={data.onOpenStates}
          className="font-mono text-[11px] text-accent-fg hover:text-white cursor-pointer"
        >
          {tr("matriz", "matrix")}
        </button>
      </div>
      <div className="p-3 space-y-2">
        <div className="font-mono text-[11px] text-accent-fg">
          State: <strong className="text-white">{data.activeRobotState}</strong>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {data.requests.map((req) => (
            <button
              key={req}
              type="button"
              onClick={() => data.onSimulate(req)}
              className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-all cursor-pointer ${
                data.simRequest === req
                  ? "border-accent-bright bg-accent text-white"
                  : "border-line-strong bg-void text-slate-300 hover:text-white"
              }`}
            >
              {req}
            </button>
          ))}
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function SubsystemFlowNode({ data }: NodeProps<Node<SubsystemNodeData>>) {
  const {
    subsystem,
    activeRequest,
    activeStateName,
    setpointLabel,
    barPct,
    activeDir,
    selected,
    errorCount,
    onSelect,
  } = data;
  const isLed = isLedSubsystem(subsystem);
  const isPwm = !isLed && isPwmMotorVendor(subsystem.motor?.vendor);
  const vendor = isLed
    ? subsystem.leds.driver === "candle"
      ? "CANdle"
      : "AddressableLED"
    : getMotorVendorMeta(subsystem.motor?.vendor).shortLabel;
  const theme = getSubsystemTheme(subsystem.type);
  const hwIdLabel = isLed
    ? subsystem.leds.driver === "candle"
      ? `CAN ${subsystem.leds.canId ?? 30}`
      : `PWM ${subsystem.leds.pwmPort ?? 0}`
    : isPwm
      ? `PWM ${subsystem.motor?.pwmPort ?? 0}`
      : `CAN ${subsystem.motor?.canId ?? 0}`;
  const hwDetailLabel = isLed
    ? `${vendor} · ${subsystem.leds.ledCount} LEDs`
    : `${vendor} · ${subsystem.motor?.currentLimitAmps ?? 40}A`;

  return (
    <div
      onClick={() => onSelect(subsystem.id)}
      className={`w-[270px] overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
        errorCount > 0
          ? "border-rose-500 ring-1 ring-rose-500/60 bg-[#1c1624] shadow-[0_0_24px_-6px_rgba(244,63,94,0.45)]"
          : selected
            ? "border-accent-bright bg-elevated shadow-[0_0_24px_-6px_rgba(59,130,246,0.55)]"
            : activeDir !== 0
              ? "border-accent-border bg-[#152036] shadow-lg"
              : "border-line-strong bg-surface hover:border-accent-border"
      }`}
    >
      <div className={`h-1 w-full ${errorCount > 0 ? "bg-rose-500" : theme.barBg}`} />
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center justify-between border-b border-hairline bg-accent/75 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <SubsystemIcon
            type={subsystem.type}
            className={`h-3.5 w-3.5 shrink-0 ${
              subsystem.type === "roller" ||
              subsystem.type === "shooter" ||
              subsystem.type === "indexer"
                ? activeDir > 0
                  ? `${theme.iconText} animate-motor-cw`
                  : activeDir < 0
                    ? `${theme.iconText} animate-motor-ccw`
                    : theme.iconText
                : activeDir !== 0
                  ? theme.iconText
                  : theme.iconText
            }`}
          />
          <span className="truncate font-headline text-[13px] font-semibold text-white">
            {subsystem.name}
          </span>
        </div>
        {errorCount > 0 ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
            <AlertTriangle className="h-2.5 w-2.5" />
            {errorCount}
          </span>
        ) : (
          <span className="font-mono text-[11px] text-accent-fg">
            {hwIdLabel}
          </span>
        )}
      </div>

      <div className="p-3 space-y-2">
        <div className="flex items-center justify-between font-mono text-[11px]">
          <span className="text-slate-300">
            {hwDetailLabel}
          </span>
          <span className={activeDir !== 0 ? "text-accent-fg font-semibold" : "text-slate-400"}>
            {setpointLabel}
          </span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-void border border-hairline">
          <div
            className="h-full bg-accent-bright transition-all duration-300"
            style={{ width: `${barPct}%` }}
          />
        </div>

        <div className="font-mono text-[11px] text-slate-400">
          {activeRequest} → <span className="text-slate-100">{activeStateName}</span>
        </div>
      </div>
    </div>
  );
}

const nodeTypes = {
  xboxNode: XboxFlowNode,
  superNode: SuperNode,
  subsystemNode: SubsystemFlowNode,
};

export function RobotFlowView({
  onGoToStates,
  onGoToControls,
  onRequestDeleteSubsystem,
  onDuplicateSubsystem,
  forceShowAdvancedSignal = 0,
}: {
  onGoToStates: () => void;
  onGoToControls: () => void;
  onRequestDeleteSubsystem?: (sub: SubsystemConfig) => void;
  onDuplicateSubsystem?: (sub: SubsystemConfig) => void;
  forceShowAdvancedSignal?: number;
}) {
  const {
    project,
    selectedSubsystemId,
    setSelectedSubsystemId,
    generatedFiles,
    issues,
    focusRequest,
    addSubsystem,
    duplicateSubsystem,
    updateSubsystem,
    removeSubsystem,
    reorderSubsystems,
    t, tr,
  } = useProject();

  const [canvasView, setCanvasView] = useState<"blocks" | "flow">("blocks");
  const [isDragOver, setIsDragOver] = useState(false);
  const [dtPickerOpen, setDtPickerOpen] = useState(false);
  const [draggingTileId, setDraggingTileId] = useState<string | null>(null);
  const [dragOverTileId, setDragOverTileId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"code" | "summary">("code");
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (focusRequest?.tab === "subsystems" && focusRequest.advanced) {
      setShowAdvanced(true);
    }
  }, [focusRequest]);

  useEffect(() => {
    if (forceShowAdvancedSignal > 0) {
      setShowAdvanced(true);
    }
  }, [forceShowAdvancedSignal]);
  const [simRequest, setSimRequest] = useState<string>(project.superstructure.initialRequest);
  const [autoSim, setAutoSim] = useState(false);
  const [selectedJavaIdx, setSelectedJavaIdx] = useState(0);
  const [lastAddedId, setLastAddedId] = useState<string | null>(null);

  const dragCounter = useRef(0);
  const dragPayloadRef = useRef<
    | { kind: "new"; type: SubsystemType }
    | { kind: "drivetrain" }
    | { kind: "reorder"; id: string }
    | null
  >(null);
  const prevCountRef = useRef(project.subsystems.length);
  const positionsRef = useRef<Record<string, { x: number; y: number }>>({});

  useEffect(() => {
    const resetDrag = () => {
      dragPayloadRef.current = null;
      dragCounter.current = 0;
      setIsDragOver(false);
      setDraggingTileId(null);
      setDragOverTileId(null);
    };
    window.addEventListener("dragend", resetDrag);
    return () => window.removeEventListener("dragend", resetDrag);
  }, []);

  useEffect(() => {
    if (project.subsystems.length > prevCountRef.current) {
      const newest = project.subsystems[project.subsystems.length - 1];
      if (newest) {
        setLastAddedId(newest.id);
        const timer = setTimeout(() => setLastAddedId(null), 900);
        prevCountRef.current = project.subsystems.length;
        return () => clearTimeout(timer);
      }
    }
    prevCountRef.current = project.subsystems.length;
  }, [project.subsystems]);

  useEffect(() => {
    if (!autoSim || project.superstructure.requests.length <= 1) return;
    const reqs = project.superstructure.requests;
    const id = setInterval(() => {
      setSimRequest((curr) => reqs[(reqs.indexOf(curr) + 1) % reqs.length] ?? reqs[0]);
    }, 2000);
    return () => clearInterval(id);
  }, [autoSim, project.superstructure.requests]);

  const activeSimRequest = project.superstructure.requests.includes(simRequest)
    ? simRequest
    : project.superstructure.initialRequest;

  const activeRobotState =
    project.superstructure.bindings.find((b) => b.request === activeSimRequest)?.entryState ??
    project.superstructure.initialState;

  const handleManualSim = useCallback((req: string) => {
    setAutoSim(false);
    setSimRequest(req);
  }, []);

  const computedNodes = useMemo<Node[]>(() => {
    const xboxPos = positionsRef.current["xbox"] ?? { x: 30, y: 110 };
    const superPos = positionsRef.current["superstructure"] ?? { x: 315, y: 100 };

    const list: Node[] = [
      {
        id: "xbox",
        type: "xboxNode",
        position: xboxPos,
        data: {
          buttons: project.controls.pilotPriority.map((p) => ({
            label:
              p.source === "sensor"
                ? `SENSOR`
                : (p.button ?? "a")
                    .replace("Bumper", "B")
                    .replace("Trigger", "T")
                    .replace("Stick", "S")
                    .toUpperCase(),
            request: p.request,
          })),
          simRequest: activeSimRequest,
          onSimulate: handleManualSim,
          onOpenControls: onGoToControls,
        },
      },
      {
        id: "superstructure",
        type: "superNode",
        position: superPos,
        data: {
          requests: project.superstructure.requests,
          simRequest: activeSimRequest,
          activeRobotState,
          onSimulate: handleManualSim,
          onOpenStates: onGoToStates,
        },
      },
    ];

    project.subsystems.forEach((sub, idx) => {
      const subId = `sub-${sub.id}`;
      const pos = positionsRef.current[subId] ?? { x: 620, y: 40 + idx * 125 };

      if (!isMotorSubsystem(sub)) {
        const errorCount = issues.filter(
          (i) => i.targetId === sub.id && i.severity === "error",
        ).length;
        list.push({
          id: subId,
          type: "subsystemNode",
          position: pos,
          data: {
            subsystem: sub,
            activeRequest: "LED_ARBITER",
            activeStateName: sub.leds?.driver === "candle" ? "CANdle" : "AddressableLED",
            setpointLabel: `${sub.leds?.ledCount ?? 30} LEDs`,
            barPct: 100,
            activeDir: 0,
            selected: selectedSubsystemId === sub.id,
            errorCount,
            onSelect: setSelectedSubsystemId,
          },
        });
        return;
      }

      const subReq =
        project.superstructure.stateActions[activeRobotState]?.[sub.id] ?? sub.fsm.initialRequest;
      const binding = sub.fsm.bindings.find((b) => b.request === subReq);
      const activeStateName = binding?.goalState ?? binding?.entryState ?? sub.fsm.initialState;
      const stObj = sub.fsm.states.find((s) => s.name === activeStateName);
      const sp = formatSetpoint(getPrimaryMotorAction(stObj));
      const errorCount = issues.filter(
        (i) => i.targetId === sub.id && i.severity === "error",
      ).length;

      list.push({
        id: subId,
        type: "subsystemNode",
        position: pos,
        data: {
          subsystem: sub,
          activeRequest: subReq,
          activeStateName,
          setpointLabel: sp.label,
          barPct: sp.barPct,
          activeDir: sp.activeDir,
          selected: selectedSubsystemId === sub.id,
          errorCount,
          onSelect: setSelectedSubsystemId,
        },
      });
    });

    return list;
  }, [
    project,
    activeSimRequest,
    activeRobotState,
    selectedSubsystemId,
    issues,
    setSelectedSubsystemId,
    onGoToControls,
    onGoToStates,
    handleManualSim,
  ]);

  const [nodes, setNodes] = useState<Node[]>(computedNodes);
  useEffect(() => {
    setNodes(computedNodes);
  }, [computedNodes]);

  const onNodesChange: OnNodesChange<Node> = useCallback((changes) => {
    setNodes((nds) => changes.applyTo(nds));
  }, []);

  const onNodeDragStop: OnNodeDrag<Node> = useCallback((_event, node) => {
    positionsRef.current[node.id] = node.position;
  }, []);

  const edges = useMemo<Edge[]>(() => {
    const isDriving = activeSimRequest !== project.superstructure.initialRequest;
    const result: Edge[] = [
      {
        id: "e-xbox-super",
        source: "xbox",
        target: "superstructure",
        animated: isDriving,
        style: {
          stroke: isDriving ? "#60a5fa" : "#2c3f61",
          strokeWidth: isDriving ? 2.2 : 1.4,
        },
      },
    ];

    for (const sub of project.subsystems) {
      if (!isMotorSubsystem(sub)) continue;
      const subReq =
        project.superstructure.stateActions[activeRobotState]?.[sub.id] ?? sub.fsm.initialRequest;
      const active = subReq !== sub.fsm.initialRequest;
      result.push({
        id: `e-super-${sub.id}`,
        source: "superstructure",
        target: `sub-${sub.id}`,
        animated: active,
        style: {
          stroke: active ? "#60a5fa" : "#2c3f61",
          strokeWidth: active ? 2.2 : 1.4,
        },
      });
    }

    return result;
  }, [project, activeSimRequest, activeRobotState]);

  const isDrivetrainSelected = selectedSubsystemId === "drivetrain";

  const selected = isDrivetrainSelected
    ? null
    : project.subsystems.find((s) => s.id === selectedSubsystemId) ??
      project.subsystems[0] ??
      null;

  const subJavaFiles = useMemo(() => {
    if (isDrivetrainSelected) {
      return generatedFiles.filter(
        (f) => f.path.includes("/subsystems/drive/") || f.path.includes("deploy/swerve/"),
      );
    }
    if (!selected) return [];
    const subPkg = toPackageSegment(selected.name);
    return generatedFiles.filter((f) => f.path.includes(`/subsystems/${subPkg}/`));
  }, [generatedFiles, selected, isDrivetrainSelected]);

  const openDrivetrain = () => {
    setSelectedSubsystemId("drivetrain");
  };

  // Sem drivetrain ativo, pergunta qual tipo o usuário quer antes de criar.
  const requestDrivetrain = () => {
    if (project.drivetrain?.enabled) openDrivetrain();
    else setDtPickerOpen(true);
  };

  const moveSubsystem = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= project.subsystems.length) return;
    const ids = project.subsystems.map((s) => s.id);
    const [item] = ids.splice(idx, 1);
    ids.splice(nextIdx, 0, item);
    reorderSubsystems(ids);
  };

  const clearDragState = useCallback(() => {
    dragPayloadRef.current = null;
    dragCounter.current = 0;
    setIsDragOver(false);
    setDraggingTileId(null);
    setDragOverTileId(null);
  }, []);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, kind: SubsystemType) => {
    dragPayloadRef.current = { kind: "new", type: kind };
    e.dataTransfer.setData("text/plain", kind);
    e.dataTransfer.effectAllowed = "copy";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const activePayload = dragPayloadRef.current;
    const raw = e.dataTransfer.getData("text/plain");
    clearDragState();

    if (activePayload?.kind === "new") {
      addSubsystem(activePayload.type);
      return;
    }
    if (activePayload?.kind === "drivetrain") {
      requestDrivetrain();
      return;
    }

    const kind = raw as SubsystemType;
    if (VALID_TYPES.has(kind)) {
      addSubsystem(kind);
    }
  };

  const handleTileDragStart = (e: React.DragEvent<HTMLDivElement>, subId: string) => {
    dragPayloadRef.current = { kind: "reorder", id: subId };
    e.dataTransfer.setData("text/plain", `reorder:${subId}`);
    e.dataTransfer.effectAllowed = "move";
    setDraggingTileId(subId);
  };

  const handleTileDrop = (targetId: string) => {
    const payload = dragPayloadRef.current;
    clearDragState();
    if (!payload || payload.kind !== "reorder" || payload.id === targetId) return;

    const ids = project.subsystems.map((s) => s.id);
    const fromIdx = ids.indexOf(payload.id);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    reorderSubsystems(ids);
  };

  const paletteGroups: {
    groupTitle: string;
    items: { kind: SubsystemType; title: string; desc: string }[];
  }[] = [
    {
      groupTitle: tr("Coleta & Disparo", "Intake & Shooting"),
      items: [
        { kind: "roller", title: "Intake", desc: tr("Rolo para puxar ou soltar peças", "Roller that pulls in or ejects game pieces") },
        { kind: "indexer", title: "Indexer", desc: tr("Leva a peça do intake até o shooter", "Moves the piece from the intake to the shooter") },
        { kind: "shooter", title: "Shooter", desc: tr("Roda rápida para arremessar peças", "Fast wheel that launches game pieces") },
      ],
    },
    {
      groupTitle: tr("Braços & Elevação", "Arms & Lifting"),
      items: [
        { kind: "arm", title: tr("Braço", "Arm"), desc: tr("Gira até ângulos definidos (ex.: guardar e pontuar)", "Rotates to set angles (e.g. stow and score)") },
        { kind: "elevator", title: tr("Elevador", "Elevator"), desc: tr("Sobe e desce em alturas fixas", "Moves up and down to fixed heights") },
        { kind: "turret", title: tr("Torreta", "Turret"), desc: tr("Base giratória para apontar o shooter", "Rotating base that aims the shooter") },
        { kind: "wrist", title: tr("Pulso", "Wrist"), desc: tr("Articulação na ponta do braço ou intake", "Joint at the end of the arm or intake") },
        { kind: "hood", title: "Hood", desc: tr("Ajusta a inclinação do disparo", "Adjusts the shot angle") },
      ],
    },
    {
      groupTitle: tr("Escalada & Luzes", "Climbing & Lights"),
      items: [
        { kind: "climber", title: "Climber", desc: tr("Gancho de força para subir no fim da partida", "Powered hook to climb at the end of the match") },
        { kind: "leds", title: tr("Fita de LEDs", "LED Strip"), desc: tr("Luzes coloridas para sinalizar estados ao piloto", "Colored lights that signal states to the driver") },
        { kind: "generic", title: tr("Motor Simples", "Simple Motor"), desc: tr("Qualquer outro motor básico liga/desliga", "Any other basic on/off motor") },
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <DrivetrainPickerDialog open={dtPickerOpen} onOpenChange={setDtPickerOpen} />
      <PageHeader
        title={tr("Editor do Robô", "Robot Editor")}
        description={tr("Arraste ou clique nos mecanismos à esquerda para montar seu robô.", "Drag or click the mechanisms on the left to build your robot.")}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Zone 1: Left Component Library Sidebar */}
        <Card data-tour="subsystem-palette" className="lg:col-span-3 flex flex-col">
          <CardHeader>
            <CardTitle>{tr("Componentes", "Components")}</CardTitle>
            <CardDescription>{tr("Arraste para o quadro ou clique para adicionar", "Drag onto the board or click to add")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2.5">
              <p className="font-headline text-xs font-semibold uppercase tracking-wider text-sky-400">
                {tr("Base / Tração", "Base / Drivetrain")}
              </p>
              <button
                type="button"
                draggable
                onDragStart={(e) => {
                  dragPayloadRef.current = { kind: "drivetrain" };
                  e.dataTransfer.setData("text/plain", "drivetrain");
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={clearDragState}
                onClick={requestDrivetrain}
                className={cn(
                  "group w-full select-none flex items-center gap-3 rounded-xl border p-3 text-left transition-all duration-150 hover:scale-[1.02] hover:border-accent-bright hover:bg-elevated active:scale-[0.98] cursor-grab active:cursor-grabbing",
                  isDrivetrainSelected
                    ? "border-sky-400 bg-elevated"
                    : "border-line-hover bg-panel",
                )}
              >
                <span className="h-8 w-1 shrink-0 rounded-full bg-sky-400" />
                <Compass className="h-5 w-5 shrink-0 text-sky-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-headline text-sm font-semibold text-white">{tr("Tração (Rodas)", "Drivetrain (Wheels)")}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {project.drivetrain?.enabled
                      ? `${project.drivetrain.type} · ${project.drivetrain.maxSpeedMps} m/s`
                      : tr("Move o robô pela quadra (Tank, Swerve, Mecanum)", "Drives the robot around the field (Tank, Swerve, Mecanum)")}
                  </p>
                </div>
                {project.drivetrain?.enabled ? (
                  <Badge variant="success" className="text-[10px]">
                    {tr("Ativo", "Active")}
                  </Badge>
                ) : (
                  <Plus className="h-4 w-4 text-slate-500 group-hover:text-white shrink-0" />
                )}
              </button>
            </div>

            {paletteGroups.map((group) => (
              <div key={group.groupTitle} className="space-y-2.5">
                <p className="font-headline text-xs font-semibold uppercase tracking-wider text-accent-fg">
                  {group.groupTitle}
                </p>
                <div className="flex flex-col gap-2">
                  {group.items.map((item) => {
                    const theme = getSubsystemTheme(item.kind);
                    return (
                      <div
                        key={item.kind}
                        role="button"
                        tabIndex={0}
                        draggable
                        onDragStart={(e) => handleDragStart(e, item.kind)}
                        onDragEnd={clearDragState}
                        onClick={() => addSubsystem(item.kind)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            addSubsystem(item.kind);
                          }
                        }}
                        className="group select-none flex items-center gap-3 rounded-xl border border-line-hover bg-panel p-3 text-left transition-all duration-150 hover:scale-[1.02] hover:border-accent-bright hover:bg-elevated active:scale-[0.98] cursor-grab active:cursor-grabbing"
                      >
                        <span className={`h-8 w-1 shrink-0 rounded-full ${theme.barBg}`} />
                        <SubsystemIcon
                          type={item.kind}
                          className={`h-5 w-5 shrink-0 ${theme.iconText}`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-headline text-sm font-semibold text-white">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">{item.desc}</p>
                        </div>
                        <Plus className="h-4 w-4 text-slate-500 group-hover:text-white shrink-0" />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Zone 2 & 3: Right Main Column */}
        <div className="lg:col-span-9 space-y-6">
          {/* Zone 2: Top Canvas Card ("Seu Robô") */}
          <Card className={cn("flex flex-col overflow-hidden", canvasView === "flow" && "h-[440px]")}>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-hairline py-4">
              <div className="flex items-center gap-3">
                <CardTitle>{tr("Seu Robô", "Your Robot")}</CardTitle>
                <Badge variant="default">
                  {project.subsystems.length}{" "}
                  {project.subsystems.length === 1 ? tr("subsistema", "subsystem") : tr("subsistemas", "subsystems")}
                </Badge>
              </div>

              <div className="flex items-center gap-1 rounded-lg border border-hairline bg-void p-1">
                <button
                  type="button"
                  onClick={() => setCanvasView("blocks")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                    canvasView === "blocks"
                      ? "bg-accent border border-accent-bright/70 text-white"
                      : "border border-transparent text-slate-400 hover:text-white",
                  )}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  {tr("Blocos", "Blocks")}
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasView("flow")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                    canvasView === "flow"
                      ? "bg-accent border border-accent-bright/70 text-white"
                      : "border border-transparent text-slate-400 hover:text-white",
                  )}
                >
                  <Workflow className="h-3.5 w-3.5" />
                  {tr("Fluxo SuperStructure", "SuperStructure Flow")}
                </button>
              </div>
            </CardHeader>

            <CardContent
              className="flex-1 min-h-0 p-0 relative overflow-hidden"
              onDragEnter={(e) => {
                e.preventDefault();
                if (dragPayloadRef.current?.kind === "reorder") return;
                dragCounter.current += 1;
                if (dragCounter.current === 1) setIsDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragPayloadRef.current?.kind === "reorder") {
                  e.dataTransfer.dropEffect = "move";
                } else {
                  e.dataTransfer.dropEffect = "copy";
                  if (!isDragOver) setIsDragOver(true);
                }
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                if (dragPayloadRef.current?.kind === "reorder") return;
                dragCounter.current = Math.max(0, dragCounter.current - 1);
                if (dragCounter.current === 0) setIsDragOver(false);
              }}
              onDrop={handleDrop}
            >
              {canvasView === "blocks" ? (
                <div
                  key="blocks"
                  className={cn(
                    "relative min-h-[230px] max-h-[440px] w-full overflow-y-auto bg-void transition-colors animate-fade-in",
                    isDragOver && "ring-2 ring-inset ring-accent-bright bg-[#0f182a]",
                  )}
                >
                  <div className="pointer-events-none absolute inset-0 bg-canvas-grid" />
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_0%,rgba(20,44,79,0.55),transparent_70%)]" />

                  <div className="relative z-10 min-h-[230px] p-5">
                    {project.subsystems.length === 0 && !project.drivetrain?.enabled && !isDragOver ? (
                      <div className="flex h-[190px] flex-col items-center justify-center text-center text-slate-400">
                        <Blocks className="h-12 w-12 text-slate-500" />
                        <p className="mt-3 font-headline text-lg font-medium text-slate-200">
                          {tr("Arraste um mecanismo ou clique na barra à esquerda", "Drag a mechanism or click the bar on the left")}
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-4">
                        {project.drivetrain?.enabled && (() => {
                          const dt = project.drivetrain;
                          const dtErrors = issues.filter(
                            (i) => i.targetId === "drivetrain" && i.severity === "error",
                          ).length;
                          const dtLabel =
                            dt.type === "ctre_swerve"
                              ? "CTRE Swerve"
                              : dt.type === "yagsl"
                                ? "YAGSL"
                                : dt.type === "akit_swerve"
                                  ? "AKit Swerve"
                                  : dt.type === "differential"
                                    ? "Tank"
                                    : "Mecanum";
                          return (
                            <div
                              onClick={openDrivetrain}
                              className={cn(
                                "group relative select-none overflow-hidden aspect-square rounded-xl border-2 bg-[#142038] flex flex-col justify-between text-center transition-all duration-200 cursor-pointer hover:border-accent-bright hover:bg-[#192844]",
                                isDrivetrainSelected
                                  ? "border-sky-400 bg-[#1b2c4a] shadow-lg animate-select-bounce"
                                  : "border-line-strong",
                                dtErrors > 0 && "border-rose-500 ring-1 ring-rose-500/60",
                              )}
                            >
                              <div
                                className={cn(
                                  "h-1.5 w-full shrink-0",
                                  dtErrors > 0 ? "bg-rose-500" : "bg-sky-400",
                                )}
                              />
                              <div className="relative flex flex-1 flex-col items-center justify-center px-3 pt-4 pb-2">
                                {dtErrors > 0 && (
                                  <span className="absolute right-2 top-1.5 inline-flex items-center gap-0.5 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    {dtErrors}
                                  </span>
                                )}
                                <Compass className="h-8 w-8 text-sky-400 transition-transform duration-200 group-hover:scale-110" />
                                <p className="mt-2 w-full truncate font-headline text-sm font-bold text-white">
                                  {tr("Tração", "Drivetrain")}
                                </p>
                                <div className="mt-1.5 flex items-center justify-center gap-1 font-mono text-[10px]">
                                  <span className="rounded bg-void px-1.5 py-0.5 text-accent-fg font-semibold">
                                    {dtLabel}
                                  </span>
                                </div>
                              </div>
                              <div className="px-3 pb-2.5 space-y-1">
                                <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
                                  <span className="truncate">
                                    {dt.gyro.type === "none" ? tr("Sem IMU", "No IMU") : dt.gyro.type}
                                  </span>
                                  <span>{dt.maxSpeedMps} m/s</span>
                                </div>
                                <div className="h-1 w-full overflow-hidden rounded-full bg-void">
                                  <div
                                    className="h-full bg-sky-400 transition-all"
                                    style={{ width: "100%" }}
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                        {project.subsystems.map((sub, idx) => {
                          const isSelected = selected?.id === sub.id;
                          const isNewlyAdded = lastAddedId === sub.id;
                          const isDraggingThis = draggingTileId === sub.id;
                          const isDropTarget = dragOverTileId === sub.id && draggingTileId !== sub.id;
                          const subErrors = issues.filter(
                            (i) => i.targetId === sub.id && i.severity === "error",
                          ).length;
                          const isLedSub = isLedSubsystem(sub);
                          const isPwmMotor = !isLedSub && isPwmMotorVendor(sub.motor?.vendor);
                          const vendorLabel = isLedSub
                            ? sub.leds.driver === "candle"
                              ? "CANdle"
                              : "PWM LED"
                            : getMotorVendorMeta(sub.motor?.vendor).shortLabel;
                          const theme = getSubsystemTheme(sub.type);
                          const currentPct = isLedSub
                            ? Math.min(100, Math.round((sub.leds.ledCount / 300) * 100))
                            : Math.min(
                                100,
                                Math.round(((sub.motor?.currentLimitAmps ?? 40) / 120) * 100),
                              );
                          const primaryBadge = isLedSub
                            ? sub.leds.driver === "candle"
                              ? `CAN ${sub.leds.canId ?? 30}`
                              : `PWM ${sub.leds.pwmPort ?? 0}`
                            : isPwmMotor
                              ? `PWM ${sub.motor?.pwmPort ?? 0}`
                              : `CAN ${sub.motor?.canId ?? 0}`;
                          const rightFootLabel = isLedSub
                            ? `${sub.leds.ledCount} LEDs`
                            : `${sub.motor?.currentLimitAmps ?? 40}A`;
                          const sensorCount = sub.sensors?.length ?? 0;

                          return (
                            <m.div key={sub.id} layout="position" transition={{ type: "spring", stiffness: 420, damping: 34 }}>
                            <div
                              draggable
                              onDragStart={(e) => handleTileDragStart(e, sub.id)}
                              onDragOver={(e) => {
                                if (dragPayloadRef.current?.kind !== "reorder") return;
                                e.preventDefault();
                                e.stopPropagation();
                                e.dataTransfer.dropEffect = "move";
                                if (dragOverTileId !== sub.id) setDragOverTileId(sub.id);
                              }}
                              onDragLeave={() => {
                                if (dragOverTileId === sub.id) setDragOverTileId(null);
                              }}
                              onDrop={(e) => {
                                if (dragPayloadRef.current?.kind !== "reorder") return;
                                e.preventDefault();
                                e.stopPropagation();
                                handleTileDrop(sub.id);
                              }}
                              onDragEnd={clearDragState}
                              onClick={() => setSelectedSubsystemId(sub.id)}
                              className={cn(
                                "group relative select-none overflow-hidden aspect-square rounded-xl border-2 bg-[#162238] flex flex-col justify-between text-center transition-all duration-200 cursor-grab active:cursor-grabbing hover:border-accent-bright hover:bg-[#192844]",
                                isSelected
                                  ? `${theme.borderActive} bg-[#1b2c4a] shadow-lg animate-select-bounce`
                                  : "border-line-strong",
                                isNewlyAdded && "animate-pop-in animate-pulse-ring",
                                isDraggingThis && "opacity-45 scale-95",
                                isDropTarget && "border-accent-bright ring-2 ring-accent-bright/40 scale-[1.03]",
                                subErrors > 0 && "border-rose-500 ring-1 ring-rose-500/60",
                              )}
                            >
                              <div
                                className={cn(
                                  "h-1.5 w-full shrink-0",
                                  subErrors > 0 ? "bg-rose-500" : theme.barBg,
                                )}
                              />
                              <div className="relative flex flex-1 flex-col items-center justify-center px-3 pt-5 pb-2">
                                <div className="absolute left-2 top-1.5 flex items-center gap-0.5 opacity-55 group-hover:opacity-100">
                                  <GripVertical className="h-3.5 w-3.5 text-slate-400" />
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      moveSubsystem(idx, -1);
                                    }}
                                    className="rounded p-0.5 text-slate-400 hover:bg-void hover:text-white disabled:opacity-25 cursor-pointer"
                                    title={tr("Mover para esquerda", "Move left")}
                                  >
                                    <ArrowLeft className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === project.subsystems.length - 1}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      moveSubsystem(idx, 1);
                                    }}
                                    className="rounded p-0.5 text-slate-400 hover:bg-void hover:text-white disabled:opacity-25 cursor-pointer"
                                    title={tr("Mover para direita", "Move right")}
                                  >
                                    <ArrowRight className="h-3 w-3" />
                                  </button>
                                </div>

                                {subErrors > 0 ? (
                                  <span className="absolute right-2 top-1.5 inline-flex items-center gap-1 rounded-full bg-rose-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow">
                                    <AlertTriangle className="h-3 w-3" />
                                    {subErrors}
                                  </span>
                                ) : sub.isDefaultTemplate ? (
                                  <span className="absolute right-2 top-1.5">
                                    <Hint hintKey="subsystems.*.basicDefaults" tone="warning" />
                                  </span>
                                ) : null}

                                <SubsystemIcon
                                  type={sub.type}
                                  className={cn("mb-2 h-9 w-9", theme.iconText)}
                                />
                                <span className="font-headline text-sm font-semibold text-white break-words">
                                  {sub.name}
                                </span>
                                <div className="mt-1.5 flex flex-wrap items-center justify-center gap-1">
                                  <Badge variant="default" className="text-[10px] px-1.5 py-0 tabular-nums">
                                    {primaryBadge}
                                  </Badge>
                                  <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                    {vendorLabel}
                                  </Badge>
                                  {!isLedSub && sub.motor && (
                                    <span className="rounded border border-hairline bg-void px-1.5 py-0 font-mono text-[10px] uppercase text-slate-300">
                                      {sub.motor.neutralMode}
                                    </span>
                                  )}
                                  {sensorCount > 0 && (
                                    <span className="rounded border border-cyan-700/60 bg-cyan-950/60 px-1.5 py-0 font-mono text-[10px] text-cyan-200">
                                      {sensorCount} {sensorCount === 1 ? "sensor" : "sensores"}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="border-t border-hairline/80 bg-panel/90 px-3 py-1.5">
                                <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums mb-1">
                                  <span>{sub.type}</span>
                                  <span className="text-slate-200">{rightFootLabel}</span>
                                </div>
                                <div className="h-1 w-full overflow-hidden rounded-full bg-void">
                                  <div
                                    className={cn("h-full transition-all duration-300", theme.barBg)}
                                    style={{ width: `${currentPct}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                            </m.div>
                          );
                        })}

                        {isDragOver && (
                          <div className="aspect-square rounded-xl border-2 border-dashed border-accent-bright/70 bg-accent/25 flex flex-col items-center justify-center gap-2 text-accent-fg animate-fade-in">
                            <Plus className="h-7 w-7" />
                            <span className="font-headline text-xs font-medium">{tr("Soltar aqui", "Drop here")}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div key="flow" className="h-full w-full bg-void animate-fade-in">
                  <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    onNodesChange={onNodesChange}
                    onNodeDragStop={onNodeDragStop}
                    nodeTypes={nodeTypes}
                    deleteKeyCode={null}
                    fitView
                    fitViewOptions={{ padding: 0.2 }}
                    minZoom={0.4}
                    maxZoom={1.6}
                  >
                    <Background
                      variant={BackgroundVariant.Dots}
                      gap={24}
                      size={1}
                      color="rgba(148,163,184,0.14)"
                    />
                    <Controls showInteractive={false} />

                    <Panel position="top-left">
                      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line-hover bg-panel/95 px-3 py-2 shadow-lg">
                        <span className="font-mono text-[11px] uppercase text-accent-fg mr-1">
                          {tr("Simular:", "Simulate:")}
                        </span>
                        {project.superstructure.requests.map((req) => (
                          <button
                            key={req}
                            type="button"
                            onClick={() => handleManualSim(req)}
                            className={`rounded-md px-2.5 py-1 font-mono text-xs transition-all cursor-pointer ${
                              activeSimRequest === req
                                ? "bg-accent border border-accent-bright text-white"
                                : "border border-line-strong bg-void text-slate-300 hover:text-white"
                            }`}
                          >
                            {req}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setAutoSim((v) => !v)}
                          className={`ml-1 rounded-md border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                            autoSim
                              ? "border-accent-bright bg-accent text-white"
                              : "border-line-strong bg-void text-slate-400 hover:text-white"
                          }`}
                        >
                          {autoSim ? "AUTO ON" : "AUTO"}
                        </button>
                      </div>
                    </Panel>
                  </ReactFlow>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Zone 3: Bottom Split — ConfigPanel + Code/Hardware Preview */}
          <ResizableSplit id="robot-config-code">
            {/* Left: FGCLib-style ConfigPanel Card */}
            <Card
              data-tour={isDrivetrainSelected ? "drivetrain-panel" : "subsystem-inspector"}
            >
              {isDrivetrainSelected ? (
                <DrivetrainPanel />
              ) : !selected ? (
                <CardContent className="flex flex-col items-center justify-center py-14 text-center gap-3">
                  <p className="text-sm text-slate-400">{t("subsystems.select_prompt")}</p>
                  <Button size="sm" variant="primary" onClick={requestDrivetrain}>
                    <Plus className="h-4 w-4" />
                    {tr("Tração (Drivetrain)", "Drivetrain")}
                  </Button>
                </CardContent>
              ) : (
                <>
                  <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-hairline pb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <SubsystemIcon
                        type={selected.type}
                        className={cn("h-5 w-5 shrink-0", getSubsystemTheme(selected.type).iconText)}
                      />
                      <CardTitle className="truncate">{selected.name}</CardTitle>
                      <Badge variant="default">
                        {isLedSubsystem(selected)
                          ? selected.leds.driver === "candle"
                            ? `CAN ${selected.leds.canId ?? 30}`
                            : `PWM ${selected.leds.pwmPort ?? 0}`
                          : `CAN ${selected.motor?.canId ?? 0}`}
                      </Badge>
                      <Badge variant="outline" className="capitalize">
                        {selected.type}
                      </Badge>
                      {selected.isDefaultTemplate && (
                        <Hint hintKey="subsystems.*.basicDefaults" tone="warning" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() =>
                          onDuplicateSubsystem
                            ? onDuplicateSubsystem(selected)
                            : duplicateSubsystem(selected.id)
                        }
                        title={t("subsystems.duplicate")}
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="destructive"
                        onClick={() =>
                          onRequestDeleteSubsystem
                            ? onRequestDeleteSubsystem(selected)
                            : removeSubsystem(selected.id)
                        }
                        title={t("subsystems.remove")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-5 pt-6">
                    {/* Nome da Classe */}
                    <Field
                      path={`subsystems.${selected.id}.name`}
                      label={t("subsystems.name")}
                      layout="row"
                      controlClassName="w-1/2"
                    >
                      <Input
                        value={selected.name}
                        className="font-mono"
                        onChange={(e) =>
                          updateSubsystem(selected.id, (prev) => ({
                            ...prev,
                            name: e.target.value.replace(/\s+/g, ""),
                          }))
                        }
                      />
                    </Field>

                    {/* LED Hardware Panel OR Motor Subsystem Inspector */}
                    {isLedSubsystem(selected) ? (
                      <div className="space-y-4">
                        <Field
                          path={`subsystems.${selected.id}.leds.driver`}
                          label="Driver LEDs"
                          layout="row"
                          controlClassName="w-1/2"
                        >
                          <Select
                            value={selected.leds.driver}
                            className="h-9 text-xs font-mono"
                            onChange={(e) => {
                              const driver = e.target.value as "addressableLed" | "candle";
                              updateSubsystem(selected.id, (prev) => ({
                                ...prev,
                                leds: {
                                  ...(prev.leds ?? { driver: "addressableLed", ledCount: 30 }),
                                  driver,
                                  pwmPort:
                                    driver === "addressableLed" ? prev.leds?.pwmPort ?? 0 : prev.leds?.pwmPort,
                                  canId: driver === "candle" ? prev.leds?.canId ?? 30 : prev.leds?.canId,
                                },
                              }));
                            }}
                          >
                            <option value="addressableLed">AddressableLED (PWM)</option>
                            <option value="candle">CTRE CANdle (CAN)</option>
                          </Select>
                        </Field>

                        <Field
                          path={`subsystems.${selected.id}.leds.ledCount`}
                          label={tr("Quantidade de LEDs", "LED count")}
                          layout="row"
                          controlClassName="w-1/2"
                        >
                          <UnitInput
                            unit="LEDs"
                            type="number"
                            min={1}
                            max={300}
                            value={selected.leds.ledCount}
                            onChange={(e) =>
                              updateSubsystem(selected.id, (prev) => ({
                                ...prev,
                                leds: {
                                  ...(prev.leds ?? { driver: "addressableLed", ledCount: 30 }),
                                  ledCount: Math.min(300, Math.max(1, Number.parseInt(e.target.value || "30", 10) || 1)),
                                },
                              }))
                            }
                          />
                        </Field>

                        {selected.leds.driver === "addressableLed" ? (
                          <Field
                            path={`subsystems.${selected.id}.leds.pwmPort`}
                            label={tr("Porta PWM", "PWM port")}
                            layout="row"
                            controlClassName="w-1/2"
                          >
                            <UnitInput
                              unit="PWM"
                              type="number"
                              min={0}
                              max={9}
                              value={selected.leds.pwmPort ?? 0}
                              onChange={(e) =>
                                updateSubsystem(selected.id, (prev) => ({
                                  ...prev,
                                  leds: {
                                    ...(prev.leds ?? { driver: "addressableLed", ledCount: 30 }),
                                    pwmPort: Math.min(9, Math.max(0, Number.parseInt(e.target.value || "0", 10) || 0)),
                                  },
                                }))
                              }
                            />
                          </Field>
                        ) : (
                          <>
                            <Field
                              path={`subsystems.${selected.id}.leds.canId`}
                              label="CAN ID CANdle"
                              layout="row"
                              controlClassName="w-1/2"
                            >
                              <UnitInput
                                unit="ID"
                                type="number"
                                min={0}
                                max={62}
                                value={selected.leds.canId ?? 30}
                                onChange={(e) =>
                                  updateSubsystem(selected.id, (prev) => ({
                                    ...prev,
                                    leds: {
                                      ...(prev.leds ?? { driver: "candle", ledCount: 30 }),
                                      canId: Math.min(62, Math.max(0, Number.parseInt(e.target.value || "30", 10) || 0)),
                                    },
                                  }))
                                }
                              />
                            </Field>
                            <Field
                              path={`subsystems.${selected.id}.leds.canBus`}
                              label={tr("Barramento CAN", "CAN bus")}
                              layout="row"
                              controlClassName="w-1/2"
                            >
                              <Input
                                value={selected.leds.canBus ?? ""}
                                placeholder="rio"
                                className="font-mono"
                                onChange={(e) =>
                                  updateSubsystem(selected.id, (prev) => ({
                                    ...prev,
                                    leds: {
                                      ...(prev.leds ?? { driver: "candle", ledCount: 30 }),
                                      canBus: e.target.value,
                                    },
                                  }))
                                }
                              />
                            </Field>
                          </>
                        )}
                      </div>
                    ) : isMotorSubsystem(selected) ? (() => {
                      const motorSub: MotorSubsystemConfig = selected;
                      const sensors = motorSub.sensors ?? [];
                      const motorMeta = getMotorVendorMeta(motorSub.motor.vendor);
                      const isPwmMotor = motorMeta.transport === "pwm";
                      const isClosedLoopMotor = motorMeta.closedLoop;
                      return (
                        <div className="space-y-5">
                          {/* CAN ID or PWM Port */}
                          {isPwmMotor ? (
                            <Field
                              path={`subsystems.${motorSub.id}.motor.pwmPort`}
                              label={t("subsystems.pwm_port")}
                              layout="row"
                              controlClassName="w-1/2"
                            >
                              <UnitInput
                                unit="PWM"
                                type="number"
                                min={0}
                                max={9}
                                value={motorSub.motor.pwmPort ?? 0}
                                onChange={(e) =>
                                  updateSubsystem(motorSub.id, (prev) =>
                                    prev.motor
                                      ? {
                                          ...prev,
                                          motor: {
                                            ...prev.motor,
                                            pwmPort: Math.min(
                                              9,
                                              Math.max(0, Number.parseInt(e.target.value || "0", 10) || 0),
                                            ),
                                          },
                                        }
                                      : prev,
                                  )
                                }
                              />
                            </Field>
                          ) : (
                            <Field
                              path={`subsystems.${motorSub.id}.motor.canId`}
                              label={t("subsystems.can_id")}
                              layout="row"
                              controlClassName="w-1/2"
                            >
                              <UnitInput
                                unit="ID"
                                type="number"
                                min={0}
                                max={62}
                                value={motorSub.motor.canId}
                                onChange={(e) =>
                                  updateSubsystem(motorSub.id, (prev) =>
                                    prev.motor
                                      ? {
                                          ...prev,
                                          motor: {
                                            ...prev.motor,
                                            canId: Math.min(
                                              62,
                                              Math.max(0, Number.parseInt(e.target.value || "0", 10) || 0),
                                            ),
                                          },
                                        }
                                      : prev,
                                  )
                                }
                              />
                            </Field>
                          )}

                          {/* Motor Controller Selector (CAN + PWM) */}
                          <Field
                            path={`subsystems.${motorSub.id}.motor.vendor`}
                            label={t("subsystems.vendor")}
                            layout="row"
                            controlClassName="w-1/2"
                          >
                            <Select
                              className="h-8 text-xs"
                              value={motorSub.motor.vendor}
                              onChange={(e) => {
                                const nextVendor = e.target.value as MotorVendor;
                                const nextIsPwm = isPwmMotorVendor(nextVendor);
                                updateSubsystem(motorSub.id, (prev) =>
                                  prev.motor
                                    ? {
                                        ...prev,
                                        motor: {
                                          ...prev.motor,
                                          vendor: nextVendor,
                                          pwmPort: nextIsPwm ? (prev.motor.pwmPort ?? 0) : prev.motor.pwmPort,
                                          followers: nextIsPwm ? undefined : prev.motor.followers,
                                        },
                                      }
                                    : prev,
                                );
                              }}
                            >
                              <optgroup label="Advanced (MotorIO — CAN + Encoder / PID)">
                                {MOTOR_VENDOR_GROUPS.canClosedLoop.map((id) => (
                                  <option key={id} value={id}>
                                    {MOTOR_VENDOR_META[id].label}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label={tr("Basic CAN (BasicMotorIO — Malha Aberta)", "Basic CAN (BasicMotorIO — Open Loop)")}>
                                {MOTOR_VENDOR_GROUPS.canOpenLoop.map((id) => (
                                  <option key={id} value={id}>
                                    {MOTOR_VENDOR_META[id].label}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Basic PWM (BasicMotorIO — roboRIO 0–9)">
                                {MOTOR_VENDOR_GROUPS.pwm.map((id) => (
                                  <option key={id} value={id}>
                                    {MOTOR_VENDOR_META[id].label}
                                  </option>
                                ))}
                              </optgroup>
                            </Select>
                          </Field>

                          {/* Current Limit */}
                          <div className="space-y-2.5 pt-1">
                            <Field
                              path={`subsystems.${motorSub.id}.motor.currentLimitAmps`}
                              label={t("subsystems.current_limit")}
                              layout="row"
                              controlClassName="w-28"
                            >
                              <UnitInput
                                unit="A"
                                type="number"
                                min={1}
                                max={120}
                                value={motorSub.motor.currentLimitAmps}
                                onChange={(e) =>
                                  updateSubsystem(motorSub.id, (prev) =>
                                    prev.motor
                                      ? {
                                          ...prev,
                                          motor: {
                                            ...prev.motor,
                                            currentLimitAmps: Math.min(
                                              120,
                                              Math.max(1, Number.parseInt(e.target.value || "40", 10) || 40),
                                            ),
                                          },
                                        }
                                      : prev,
                                  )
                                }
                              />
                            </Field>
                            <input
                              type="range"
                              min={10}
                              max={120}
                              step={5}
                              value={motorSub.motor.currentLimitAmps}
                              onChange={(e) =>
                                updateSubsystem(motorSub.id, (prev) =>
                                  prev.motor
                                    ? {
                                        ...prev,
                                        motor: {
                                          ...prev.motor,
                                          currentLimitAmps: Number.parseInt(e.target.value, 10),
                                        },
                                      }
                                    : prev,
                                )
                              }
                              className="w-full"
                            />
                          </div>

                          {/* Follower motors (Ciprix withMotorLeader) */}
                          {!isPwmMotor && (() => {
                            const followers = motorSub.motor.followers ?? [];
                            const setFollowers = (
                              fn: (curr: NonNullable<MotorSubsystemConfig["motor"]["followers"]>) => NonNullable<MotorSubsystemConfig["motor"]["followers"]>,
                            ) =>
                              updateSubsystem(motorSub.id, (prev) =>
                                prev.motor
                                  ? {
                                      ...prev,
                                      motor: {
                                        ...prev.motor,
                                        followers: (() => {
                                          const next = fn(prev.motor.followers ?? []);
                                          return next.length > 0 ? next : undefined;
                                        })(),
                                      },
                                    }
                                  : prev,
                              );
                            return (
                              <div className="space-y-2.5 border-t border-hairline pt-3">
                                <Field
                                  path={`subsystems.${motorSub.id}.motor.followers`}
                                  label={tr(
                                    `Motores no subsistema: ${followers.length + 1}`,
                                    `Motors in subsystem: ${followers.length + 1}`,
                                  )}
                                  layout="row"
                                >
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={followers.length >= MAX_FOLLOWERS}
                                    onClick={() =>
                                      setFollowers((curr) => {
                                        const used = collectUsedCanIds(project.subsystems);
                                        for (const f of curr) used.add(f.canId);
                                        let canId = motorSub.motor.canId + 1;
                                        while (used.has(canId) && canId < 62) canId++;
                                        return [...curr, { canId, inverted: false }];
                                      })
                                    }
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    {tr("Adicionar motor", "Add motor")}
                                  </Button>
                                </Field>
                                {followers.map((f, i) => (
                                  <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2.5">
                                    <Field
                                      path={`subsystems.${motorSub.id}.motor.followers.${i}.canId`}
                                      label={tr(`Seguidor ${i + 1} · ID CAN`, `Follower ${i + 1} · CAN ID`)}
                                    >
                                      <UnitInput
                                        unit="CAN"
                                        type="number"
                                        min={0}
                                        max={62}
                                        value={f.canId}
                                        onChange={(e) => {
                                          const v = Number.parseInt(e.target.value, 10);
                                          if (!Number.isFinite(v)) return;
                                          const canId = Math.min(62, Math.max(0, v));
                                          setFollowers((curr) => curr.map((x, j) => (j === i ? { ...x, canId } : x)));
                                        }}
                                      />
                                    </Field>
                                    <Field
                                      path={`subsystems.${motorSub.id}.motor.followers.${i}.inverted`}
                                      label={tr("Gira ao contrário do líder", "Opposite to leader")}
                                    >
                                      <div className="flex h-9 items-center justify-between rounded-md border border-hairline bg-void px-3">
                                        <span className="text-xs text-slate-300">{tr("Invertido", "Inverted")}</span>
                                        <Switch
                                          checked={f.inverted}
                                          onCheckedChange={(checked) =>
                                            setFollowers((curr) =>
                                              curr.map((x, j) => (j === i ? { ...x, inverted: checked } : x)),
                                            )
                                          }
                                        />
                                      </div>
                                    </Field>
                                    <button
                                      type="button"
                                      aria-label={tr(`Remover seguidor ${i + 1}`, `Remove follower ${i + 1}`)}
                                      className="mb-0.5 flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-hairline text-slate-400 hover:border-rose-500/60 hover:text-rose-400"
                                      onClick={() => setFollowers((curr) => curr.filter((_, j) => j !== i))}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            );
                          })()}

                          {/* Presence Sensors */}
                          <div
                            data-tour="subsystem-sensors"
                            className="rounded-xl border border-hairline bg-[#0b111e]/60 p-3.5 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Radar className="h-4 w-4 text-cyan-300" />
                                <span className="text-sm font-medium text-white">
                                  {t("subsystems.sensors_title")}
                                </span>
                                <Badge variant="default">{sensors.length}</Badge>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5 text-xs"
                                onClick={() => {
                                  const nextIdx = sensors.length + 1;
                                  const newSensor: SensorConfig = {
                                    id: `sen-${Date.now().toString(36)}`,
                                    name: nextIdx === 1 ? "hasPiece" : `sensor${nextIdx}`,
                                    type: "dio",
                                    channel: sensors.length,
                                    inverted: true,
                                  };
                                  updateSubsystem(motorSub.id, (prev) => ({
                                    ...prev,
                                    sensors: [...(prev.sensors ?? []), newSensor],
                                  }));
                                }}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                {t("subsystems.add_sensor")}
                              </Button>
                            </div>

                            {sensors.map((sensor, sIdx) => {
                              const patchSensor = (nextSensor: SensorConfig) => {
                                updateSubsystem(motorSub.id, (prev) => ({
                                  ...prev,
                                  sensors: (prev.sensors ?? []).map((item, i) =>
                                    i === sIdx ? nextSensor : item,
                                  ),
                                }));
                              };
                              return (
                                <div
                                  key={sensor.id}
                                  className="space-y-2 rounded-lg border border-hairline bg-panel p-3"
                                >
                                  <div className="flex items-end gap-2">
                                    <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.name`} label={tr("Nome (Java)", "Name (Java)")} className="flex-1">
                                      <Input
                                        value={sensor.name}
                                        className="h-8 font-mono text-xs"
                                        onChange={(e) =>
                                          patchSensor({
                                            ...sensor,
                                            name: e.target.value.replace(/[^A-Za-z0-9_]/g, ""),
                                          })
                                        }
                                      />
                                    </Field>
                                    <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.type`} label={tr("Tipo", "Type")} className="w-36">
                                      <Select
                                        value={sensor.type}
                                        className="h-8 font-mono text-xs"
                                        onChange={(e) => {
                                          const nextType = e.target.value as SensorType;
                                          if (nextType === "dio") {
                                            patchSensor({
                                              id: sensor.id,
                                              name: sensor.name,
                                              type: "dio",
                                              channel: 0,
                                              inverted: true,
                                            });
                                          } else if (nextType === "canrange") {
                                            patchSensor({
                                              id: sensor.id,
                                              name: sensor.name,
                                              type: "canrange",
                                              canId: 20,
                                              canBus: "",
                                              thresholdMeters: 0.2,
                                            });
                                          } else {
                                            patchSensor({
                                              id: sensor.id,
                                              name: sensor.name,
                                              type: "lasercan",
                                              canId: 21,
                                              thresholdMm: 150,
                                            });
                                          }
                                        }}
                                      >
                                        <option value="dio">Beam Break (DIO)</option>
                                        <option value="canrange">CANrange (CTRE)</option>
                                        <option value="lasercan">LaserCAN (Grapple)</option>
                                      </Select>
                                    </Field>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-8 w-8"
                                      onClick={() =>
                                        updateSubsystem(motorSub.id, (prev) => ({
                                          ...prev,
                                          sensors: (prev.sensors ?? []).filter((_, i) => i !== sIdx),
                                        }))
                                      }
                                    >
                                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                                    </Button>
                                  </div>

                                  {sensor.type === "dio" && (
                                    <div className="grid grid-cols-2 gap-2">
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.channel`} label={tr("Canal DIO", "DIO channel")}>
                                        <UnitInput
                                          unit="DIO"
                                          type="number"
                                          min={0}
                                          max={25}
                                          value={sensor.channel}
                                          onChange={(e) =>
                                            patchSensor({
                                              ...sensor,
                                              channel: Math.min(25, Math.max(0, Number.parseInt(e.target.value || "0", 10) || 0)),
                                            })
                                          }
                                        />
                                      </Field>
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.inverted`} label={tr("Invertido (NPN)", "Inverted (NPN)")}>
                                        <div className="flex h-9 items-center justify-between rounded-md border border-hairline bg-void px-3">
                                          <span className="text-xs text-slate-300">Active-low</span>
                                          <Switch
                                            checked={sensor.inverted}
                                            onCheckedChange={(checked) =>
                                              patchSensor({ ...sensor, inverted: checked })
                                            }
                                          />
                                        </div>
                                      </Field>
                                    </div>
                                  )}

                                  {sensor.type === "canrange" && (
                                    <div className="grid grid-cols-3 gap-2">
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.canId`} label="CAN ID">
                                        <Input
                                          type="number"
                                          min={0}
                                          max={62}
                                          value={sensor.canId}
                                          className="h-8 font-mono text-xs"
                                          onChange={(e) =>
                                            patchSensor({
                                              ...sensor,
                                              canId: Math.min(62, Math.max(0, Number.parseInt(e.target.value || "20", 10) || 0)),
                                            })
                                          }
                                        />
                                      </Field>
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.canBus`} label="CAN Bus">
                                        <Input
                                          value={sensor.canBus}
                                          placeholder="rio"
                                          className="h-8 font-mono text-xs"
                                          onChange={(e) =>
                                            patchSensor({ ...sensor, canBus: e.target.value })
                                          }
                                        />
                                      </Field>
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.thresholdMeters`} label={tr("Limiar (m)", "Threshold (m)")}>
                                        <Input
                                          type="number"
                                          step={0.01}
                                          min={0.01}
                                          max={4}
                                          value={sensor.thresholdMeters}
                                          className="h-8 font-mono text-xs"
                                          onChange={(e) =>
                                            patchSensor({
                                              ...sensor,
                                              thresholdMeters: Math.min(4, Math.max(0.01, Number.parseFloat(e.target.value || "0.2") || 0.2)),
                                            })
                                          }
                                        />
                                      </Field>
                                    </div>
                                  )}

                                  {sensor.type === "lasercan" && (
                                    <div className="grid grid-cols-2 gap-2">
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.canId`} label="CAN ID (rio)">
                                        <Input
                                          type="number"
                                          min={0}
                                          max={62}
                                          value={sensor.canId}
                                          className="h-8 font-mono text-xs"
                                          onChange={(e) =>
                                            patchSensor({
                                              ...sensor,
                                              canId: Math.min(62, Math.max(0, Number.parseInt(e.target.value || "21", 10) || 0)),
                                            })
                                          }
                                        />
                                      </Field>
                                      <Field path={`subsystems.${motorSub.id}.sensors.${sensor.id}.thresholdMm`} label={tr("Limiar (mm)", "Threshold (mm)")}>
                                        <Input
                                          type="number"
                                          step={5}
                                          min={10}
                                          max={4000}
                                          value={sensor.thresholdMm}
                                          className="h-8 font-mono text-xs"
                                          onChange={(e) =>
                                            patchSensor({
                                              ...sensor,
                                              thresholdMm: Math.min(4000, Math.max(10, Number.parseInt(e.target.value || "150", 10) || 150)),
                                            })
                                          }
                                        />
                                      </Field>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                    {/* FGCLib-style Show Advanced Switch */}
                    <div className="border-t border-hairline pt-4 flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-white">
                          {tr("Mostrar Configurações Avançadas", "Show Advanced Settings")}
                        </p>
                        <p className="text-xs text-slate-400">
                          {tr("CAN, Neutro, Inversão, PID/SVAG, Física Sim e Pit Self-Test", "CAN, Neutral, Inversion, PID/SVAG, Sim Physics and Pit Self-Test")}
                        </p>
                      </div>
                      <Switch checked={showAdvanced} onCheckedChange={setShowAdvanced} />
                    </div>

                    {showAdvanced && (
                      <div className="space-y-4 rounded-xl border border-hairline bg-panel p-4 animate-fade-in">
                        {motorMeta.hasCanBus && (
                          <Field
                            path={`subsystems.${motorSub.id}.motor.canBus`}
                            label={t("subsystems.can_bus")}
                            layout="row"
                            controlClassName="w-1/2"
                          >
                            <Input
                              value={motorSub.motor.canBus}
                              placeholder="rio"
                              className="font-mono"
                              onChange={(e) =>
                                updateSubsystem(motorSub.id, (prev) =>
                                  prev.motor
                                    ? { ...prev, motor: { ...prev.motor, canBus: e.target.value } }
                                    : prev,
                                )
                              }
                            />
                          </Field>
                        )}

                        <Field
                          path={`subsystems.${motorSub.id}.motor.neutralMode`}
                          label={t("subsystems.neutral_mode")}
                          layout="row"
                        >
                          <div className="flex rounded-md border border-line-strong bg-void p-0.5">
                            {(["coast", "brake"] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() =>
                                  updateSubsystem(motorSub.id, (prev) =>
                                    prev.motor
                                      ? { ...prev, motor: { ...prev.motor, neutralMode: mode } }
                                      : prev,
                                  )
                                }
                                className={`rounded px-3 py-1 text-xs capitalize cursor-pointer ${
                                  motorSub.motor.neutralMode === mode
                                    ? "bg-accent text-white"
                                    : "text-slate-400"
                                }`}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        </Field>

                        <Field
                          path={`subsystems.${motorSub.id}.motor.inverted`}
                          label={t("subsystems.inverted")}
                          layout="row"
                        >
                          <Switch
                            checked={motorSub.motor.inverted}
                            onCheckedChange={(checked) =>
                              updateSubsystem(motorSub.id, (prev) =>
                                prev.motor
                                  ? { ...prev, motor: { ...prev.motor, inverted: checked } }
                                  : prev,
                              )
                            }
                          />
                        </Field>

                        <div className="grid grid-cols-2 gap-3">
                          <Field
                            path={`subsystems.${motorSub.id}.motor.gearRatio`}
                            label={t("subsystems.gear_ratio")}
                          >
                            <UnitInput
                              unit=":1"
                              type="number"
                              step={0.1}
                              min={0.1}
                              value={motorSub.motor.gearRatio}
                              onChange={(e) =>
                                updateSubsystem(motorSub.id, (prev) =>
                                  prev.motor
                                    ? {
                                        ...prev,
                                        motor: {
                                          ...prev.motor,
                                          gearRatio: Math.max(
                                            0.1,
                                            Number.parseFloat(e.target.value || "1") || 1,
                                          ),
                                        },
                                      }
                                    : prev,
                                )
                              }
                            />
                          </Field>
                          <Field
                            path={`subsystems.${motorSub.id}.motor.moiKgM2`}
                            label={t("subsystems.moi")}
                          >
                            <UnitInput
                              unit="kg·m²"
                              type="number"
                              step={0.0005}
                              min={0.0001}
                              value={motorSub.motor.moiKgM2}
                              onChange={(e) =>
                                updateSubsystem(motorSub.id, (prev) =>
                                  prev.motor
                                    ? {
                                        ...prev,
                                        motor: {
                                          ...prev.motor,
                                          moiKgM2: Math.max(
                                            0.0001,
                                            Number.parseFloat(e.target.value || "0.001") || 0.001,
                                          ),
                                        },
                                      }
                                    : prev,
                                )
                              }
                            />
                          </Field>
                        </div>

                        {/* Physics parameters for Arm / Elevator / Climber */}
                        {selected.physics && (
                          <div className="grid grid-cols-2 gap-3 border-t border-hairline pt-3">
                            <Field
                              path={`subsystems.${selected.id}.physics.massKg`}
                              label={t("subsystems.mass_kg")}
                            >
                              <UnitInput
                                unit="kg"
                                type="number"
                                step={0.5}
                                min={0.1}
                                value={selected.physics.massKg ?? 4}
                                onChange={(e) =>
                                  updateSubsystem(selected.id, (prev) => ({
                                    ...prev,
                                    physics: {
                                      ...(prev.physics ?? {}),
                                      massKg: Math.max(
                                        0.1,
                                        Number.parseFloat(e.target.value || "4") || 4,
                                      ),
                                    },
                                  }))
                                }
                              />
                            </Field>
                            {selected.type === "arm" || selected.type === "wrist" || selected.type === "hood" ? (
                              <Field
                                path={`subsystems.${selected.id}.physics.lengthMeters`}
                                label={t("subsystems.length_m")}
                              >
                                <UnitInput
                                  unit="m"
                                  type="number"
                                  step={0.05}
                                  min={0.05}
                                  value={selected.physics.lengthMeters ?? 0.5}
                                  onChange={(e) =>
                                    updateSubsystem(selected.id, (prev) => ({
                                      ...prev,
                                      physics: {
                                        ...(prev.physics ?? {}),
                                        lengthMeters: Math.max(
                                          0.05,
                                          Number.parseFloat(e.target.value || "0.5") || 0.5,
                                        ),
                                      },
                                    }))
                                  }
                                />
                              </Field>
                            ) : (
                              <Field
                                path={`subsystems.${selected.id}.physics.drumRadiusMeters`}
                                label={t("subsystems.drum_radius_m")}
                              >
                                <UnitInput
                                  unit="m"
                                  type="number"
                                  step={0.005}
                                  min={0.005}
                                  value={selected.physics.drumRadiusMeters ?? 0.025}
                                  onChange={(e) =>
                                    updateSubsystem(selected.id, (prev) => ({
                                      ...prev,
                                      physics: {
                                        ...(prev.physics ?? {}),
                                        drumRadiusMeters: Math.max(
                                          0.005,
                                          Number.parseFloat(e.target.value || "0.025") || 0.025,
                                        ),
                                      },
                                    }))
                                  }
                                />
                              </Field>
                            )}
                          </div>
                        )}

                        {/* Closed-Loop PID & SVAG + Soft Limits */}
                        {selected.closedLoop && isClosedLoopMotor && (
                          <div className="space-y-3 border-t border-hairline pt-3">
                            <p className="font-mono text-[11px] uppercase tracking-wider text-accent-fg">
                              Closed-Loop PID / SVAG
                            </p>
                            <div className="grid grid-cols-3 gap-2">
                              {(["kP", "kI", "kD"] as const).map((gain) => (
                                <Field
                                  key={gain}
                                  path={`subsystems.${selected.id}.closedLoop.${gain}`}
                                  label={gain}
                                >
                                  <Input
                                    type="number"
                                    step={0.01}
                                    className="font-mono h-8 text-xs"
                                    value={selected.closedLoop?.[gain] ?? 0}
                                    onChange={(e) => {
                                      const val = Number.parseFloat(e.target.value || "0") || 0;
                                      updateSubsystem(selected.id, (prev) => ({
                                        ...prev,
                                        closedLoop: prev.closedLoop
                                          ? { ...prev.closedLoop, [gain]: val }
                                          : undefined,
                                      }));
                                    }}
                                  />
                                </Field>
                              ))}
                            </div>
                            <div className="grid grid-cols-4 gap-2">
                              {(["kS", "kV", "kA", "kG"] as const).map((gain) => (
                                <Field
                                  key={gain}
                                  path={`subsystems.${selected.id}.closedLoop.${gain}`}
                                  label={gain}
                                >
                                  <Input
                                    type="number"
                                    step={0.01}
                                    className="font-mono h-8 text-xs"
                                    value={selected.closedLoop?.[gain] ?? 0}
                                    onChange={(e) => {
                                      const val = Number.parseFloat(e.target.value || "0") || 0;
                                      updateSubsystem(selected.id, (prev) => ({
                                        ...prev,
                                        closedLoop: prev.closedLoop
                                          ? { ...prev.closedLoop, [gain]: val }
                                          : undefined,
                                      }));
                                    }}
                                  />
                                </Field>
                              ))}
                            </div>
                            {selected.closedLoop.limitUnit && (
                              <div className="grid grid-cols-2 gap-3">
                                <Field
                                  path={`subsystems.${selected.id}.closedLoop.minLimit`}
                                  label={t("subsystems.soft_limit_min")}
                                >
                                  <UnitInput
                                    unit={selected.closedLoop.limitUnit}
                                    type="number"
                                    step={1}
                                    value={selected.closedLoop.minLimit ?? 0}
                                    onChange={(e) => {
                                      const val = Number.parseFloat(e.target.value || "0") || 0;
                                      updateSubsystem(selected.id, (prev) => ({
                                        ...prev,
                                        closedLoop: prev.closedLoop
                                          ? { ...prev.closedLoop, minLimit: val }
                                          : undefined,
                                      }));
                                    }}
                                  />
                                </Field>
                                <Field
                                  path={`subsystems.${selected.id}.closedLoop.maxLimit`}
                                  label={t("subsystems.soft_limit_max")}
                                >
                                  <UnitInput
                                    unit={selected.closedLoop.limitUnit}
                                    type="number"
                                    step={1}
                                    value={selected.closedLoop.maxLimit ?? 90}
                                    onChange={(e) => {
                                      const val = Number.parseFloat(e.target.value || "0") || 0;
                                      updateSubsystem(selected.id, (prev) => ({
                                        ...prev,
                                        closedLoop: prev.closedLoop
                                          ? { ...prev.closedLoop, maxLimit: val }
                                          : undefined,
                                      }));
                                    }}
                                  />
                                </Field>
                              </div>
                            )}

                            <div className="space-y-2.5 border-t border-hairline/70 pt-2.5">
                              <Field
                                path={`subsystems.${selected.id}.closedLoop.positionWrap`}
                                label={t("subsystems.position_wrap")}
                                layout="row"
                              >
                                <Switch
                                  checked={Boolean(selected.closedLoop.positionWrap)}
                                  onCheckedChange={(checked) =>
                                    updateSubsystem(selected.id, (prev) => ({
                                      ...prev,
                                      closedLoop: prev.closedLoop
                                        ? { ...prev.closedLoop, positionWrap: checked }
                                        : undefined,
                                    }))
                                  }
                                />
                              </Field>

                              <Field
                                path={`subsystems.${selected.id}.closedLoop.smartMotion`}
                                label={t("subsystems.smart_motion")}
                                layout="row"
                              >
                                <Switch
                                  checked={Boolean(selected.closedLoop.smartMotion)}
                                  onCheckedChange={(checked) =>
                                    updateSubsystem(selected.id, (prev) => ({
                                      ...prev,
                                      closedLoop: prev.closedLoop
                                        ? {
                                            ...prev.closedLoop,
                                            smartMotion: checked
                                              ? prev.closedLoop.smartMotion ?? {
                                                  maxVelRps: 40,
                                                  maxAccelRpss: 80,
                                                  allowedError: 1,
                                                }
                                              : undefined,
                                          }
                                        : undefined,
                                    }))
                                  }
                                />
                              </Field>

                              {selected.closedLoop.smartMotion && (
                                <div className="grid grid-cols-3 gap-2">
                                  <Field
                                    path={`subsystems.${selected.id}.closedLoop.smartMotion.maxVelRps`}
                                    label={t("subsystems.smart_vel")}
                                  >
                                    <UnitInput
                                      unit="RPS"
                                      type="number"
                                      step={1}
                                      min={0.5}
                                      value={selected.closedLoop.smartMotion.maxVelRps}
                                      onChange={(e) => {
                                        const val = Math.max(0.5, Number.parseFloat(e.target.value || "40") || 40);
                                        updateSubsystem(selected.id, (prev) => ({
                                          ...prev,
                                          closedLoop: prev.closedLoop?.smartMotion
                                            ? {
                                                ...prev.closedLoop,
                                                smartMotion: { ...prev.closedLoop.smartMotion, maxVelRps: val },
                                              }
                                            : prev.closedLoop,
                                        }));
                                      }}
                                    />
                                  </Field>
                                  <Field
                                    path={`subsystems.${selected.id}.closedLoop.smartMotion.maxAccelRpss`}
                                    label={t("subsystems.smart_accel")}
                                  >
                                    <UnitInput
                                      unit="RPS²"
                                      type="number"
                                      step={5}
                                      min={1}
                                      value={selected.closedLoop.smartMotion.maxAccelRpss}
                                      onChange={(e) => {
                                        const val = Math.max(1, Number.parseFloat(e.target.value || "80") || 80);
                                        updateSubsystem(selected.id, (prev) => ({
                                          ...prev,
                                          closedLoop: prev.closedLoop?.smartMotion
                                            ? {
                                                ...prev.closedLoop,
                                                smartMotion: { ...prev.closedLoop.smartMotion, maxAccelRpss: val },
                                              }
                                            : prev.closedLoop,
                                        }));
                                      }}
                                    />
                                  </Field>
                                  <Field
                                    path={`subsystems.${selected.id}.closedLoop.smartMotion.allowedError`}
                                    label={t("subsystems.smart_err")}
                                  >
                                    <UnitInput
                                      unit="tol"
                                      type="number"
                                      step={0.1}
                                      min={0.01}
                                      value={selected.closedLoop.smartMotion.allowedError}
                                      onChange={(e) => {
                                        const val = Math.max(0.01, Number.parseFloat(e.target.value || "1") || 1);
                                        updateSubsystem(selected.id, (prev) => ({
                                          ...prev,
                                          closedLoop: prev.closedLoop?.smartMotion
                                            ? {
                                                ...prev.closedLoop,
                                                smartMotion: { ...prev.closedLoop.smartMotion, allowedError: val },
                                              }
                                            : prev.closedLoop,
                                        }));
                                      }}
                                    />
                                  </Field>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Proteção & Saúde do motor (Ciprix MotorConfig / MotorHealth) */}
                        {(() => {
                          const pr = motorSub.protection ?? {};
                          const setProt = (patch: Partial<NonNullable<MotorSubsystemConfig["protection"]>>) =>
                            updateSubsystem(motorSub.id, (prev) => ({
                              ...prev,
                              protection: { ...(prev.protection ?? {}), ...patch },
                            }));
                          // Empty or invalid input clears the setting back to the Ciprix default.
                          const num = (
                            value: number | undefined,
                            onValue: (v: number | undefined) => void,
                            unit: string,
                            opts: { step: number; min: number; max?: number; placeholder?: string },
                          ) => (
                            <UnitInput
                              unit={unit}
                              type="number"
                              step={opts.step}
                              min={opts.min}
                              max={opts.max}
                              placeholder={opts.placeholder}
                              value={value ?? ""}
                              onChange={(e) => {
                                const v = Number.parseFloat(e.target.value);
                                onValue(
                                  Number.isFinite(v)
                                    ? Math.min(opts.max ?? Infinity, Math.max(opts.min, v))
                                    : undefined,
                                );
                              }}
                            />
                          );
                          return (
                            <div className="space-y-3 border-t border-hairline pt-3">
                              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                                {tr("Proteção & saúde do motor", "Motor protection & health")}
                              </p>
                              {isClosedLoopMotor && (
                                <>
                                  <Field
                                    path={`subsystems.${motorSub.id}.protection.stallReversalEnabled`}
                                    label={tr("Destravar sozinho (inverte ao travar)", "Auto un-jam (reverse on stall)")}
                                    layout="row"
                                  >
                                    <Switch
                                      checked={Boolean(pr.stallReversalEnabled)}
                                      onCheckedChange={(checked) =>
                                        setProt({
                                          stallReversalEnabled: checked,
                                          stallCurrentAmps: pr.stallCurrentAmps ?? 35,
                                          stallTimeSec: pr.stallTimeSec ?? 0.25,
                                          reverseTimeSec: pr.reverseTimeSec ?? 0.35,
                                          reverseOutput: pr.reverseOutput ?? 0.3,
                                        })
                                      }
                                    />
                                  </Field>
                                  {!pr.stallReversalEnabled && (
                                    <Field
                                      path={`subsystems.${motorSub.id}.protection.stallDetectionEnabled`}
                                      label={tr("Só avisar quando travar", "Only report stall")}
                                      layout="row"
                                    >
                                      <Switch
                                        checked={Boolean(pr.stallDetectionEnabled)}
                                        onCheckedChange={(checked) =>
                                          setProt({
                                            stallDetectionEnabled: checked,
                                            stallCurrentAmps: pr.stallCurrentAmps ?? 35,
                                            stallTimeSec: pr.stallTimeSec ?? 0.25,
                                          })
                                        }
                                      />
                                    </Field>
                                  )}
                                  {(pr.stallReversalEnabled || pr.stallDetectionEnabled) && (
                                    <div className="grid grid-cols-2 gap-2.5">
                                      <Field
                                        path={`subsystems.${motorSub.id}.protection.stallCurrentAmps`}
                                        label={t("subsystems.stall_current")}
                                      >
                                        {num(pr.stallCurrentAmps ?? 35, (v) => setProt({ stallCurrentAmps: v ?? 35 }), "A", { step: 1, min: 5 })}
                                      </Field>
                                      <Field
                                        path={`subsystems.${motorSub.id}.protection.stallTimeSec`}
                                        label={t("subsystems.stall_time")}
                                      >
                                        {num(pr.stallTimeSec ?? 0.25, (v) => setProt({ stallTimeSec: v ?? 0.25 }), "s", { step: 0.05, min: 0.05 })}
                                      </Field>
                                      {pr.stallReversalEnabled && (
                                        <>
                                          <Field
                                            path={`subsystems.${motorSub.id}.protection.reverseTimeSec`}
                                            label={t("subsystems.reverse_time")}
                                          >
                                            {num(pr.reverseTimeSec ?? 0.35, (v) => setProt({ reverseTimeSec: v ?? 0.35 }), "s", { step: 0.05, min: 0.05 })}
                                          </Field>
                                          <Field
                                            path={`subsystems.${motorSub.id}.protection.reverseOutput`}
                                            label={t("subsystems.reverse_output")}
                                          >
                                            {num(pr.reverseOutput ?? 0.3, (v) => setProt({ reverseOutput: v ?? 0 }), "0–1", { step: 0.05, min: 0, max: 1 })}
                                          </Field>
                                        </>
                                      )}
                                    </div>
                                  )}

                                  <Field
                                    path={`subsystems.${motorSub.id}.protection.freeSpinDetectionEnabled`}
                                    label={tr("Avisar se girar solto (correia quebrada)", "Report free spin (broken belt)")}
                                    layout="row"
                                  >
                                    <Switch
                                      checked={Boolean(pr.freeSpinDetectionEnabled)}
                                      onCheckedChange={(checked) =>
                                        setProt({
                                          freeSpinDetectionEnabled: checked,
                                          freeSpinMaxCurrentAmps: pr.freeSpinMaxCurrentAmps ?? 5,
                                          freeSpinMinVelocityRpm: pr.freeSpinMinVelocityRpm ?? 1000,
                                          freeSpinTimeSec: pr.freeSpinTimeSec ?? 0.5,
                                        })
                                      }
                                    />
                                  </Field>
                                  {pr.freeSpinDetectionEnabled && (
                                    <div className="grid grid-cols-3 gap-2.5">
                                      <Field
                                        path={`subsystems.${motorSub.id}.protection.freeSpinMaxCurrentAmps`}
                                        label={tr("Corrente abaixo de", "Current below")}
                                      >
                                        {num(pr.freeSpinMaxCurrentAmps ?? 5, (v) => setProt({ freeSpinMaxCurrentAmps: v ?? 5 }), "A", { step: 0.5, min: 0.5 })}
                                      </Field>
                                      <Field
                                        path={`subsystems.${motorSub.id}.protection.freeSpinMinVelocityRpm`}
                                        label={tr("Velocidade acima de", "Speed above")}
                                      >
                                        {num(pr.freeSpinMinVelocityRpm ?? 1000, (v) => setProt({ freeSpinMinVelocityRpm: v ?? 1000 }), "RPM", { step: 50, min: 1 })}
                                      </Field>
                                      <Field
                                        path={`subsystems.${motorSub.id}.protection.freeSpinTimeSec`}
                                        label={tr("Por", "For")}
                                      >
                                        {num(pr.freeSpinTimeSec ?? 0.5, (v) => setProt({ freeSpinTimeSec: v ?? 0.5 }), "s", { step: 0.1, min: 0.05 })}
                                      </Field>
                                    </div>
                                  )}

                                  <div className="grid grid-cols-2 gap-2.5">
                                    <Field
                                      path={`subsystems.${motorSub.id}.protection.currentWarningAmps`}
                                      label={t("subsystems.current_warning")}
                                    >
                                      {num(pr.currentWarningAmps, (v) => setProt({ currentWarningAmps: v && v > 0 ? v : undefined }), "A", { step: 1, min: 0, placeholder: tr("desligado", "off") })}
                                    </Field>
                                    <Field
                                      path={`subsystems.${motorSub.id}.protection.currentAverageSamples`}
                                      label={tr("Média da corrente", "Current average")}
                                    >
                                      {num(pr.currentAverageSamples, (v) => setProt({ currentAverageSamples: v ? Math.round(v) : undefined }), tr("ciclos", "cycles"), { step: 5, min: 1, max: 500, placeholder: "25" })}
                                    </Field>
                                    <Field
                                      path={`subsystems.${motorSub.id}.protection.closedLoopRampSec`}
                                      label={tr("Rampa closed-loop", "Closed-loop ramp")}
                                    >
                                      {num(pr.closedLoopRampSec, (v) => setProt({ closedLoopRampSec: v && v > 0 ? v : undefined }), "s", { step: 0.05, min: 0, placeholder: "0" })}
                                    </Field>
                                  </div>
                                </>
                              )}

                              <div className="grid grid-cols-2 gap-2.5">
                                <Field
                                  path={`subsystems.${motorSub.id}.protection.openLoopRampSec`}
                                  label={t("subsystems.open_loop_ramp")}
                                >
                                  {num(pr.openLoopRampSec, (v) => setProt({ openLoopRampSec: v && v > 0 ? v : undefined }), "s", { step: 0.05, min: 0, placeholder: "0" })}
                                </Field>
                                <Field
                                  path={`subsystems.${motorSub.id}.motor.supplyCurrentLimitAmps`}
                                  label={tr("Limite de corrente da bateria", "Supply current limit")}
                                >
                                  <UnitInput
                                    unit="A"
                                    type="number"
                                    step={1}
                                    min={1}
                                    max={120}
                                    placeholder={tr("padrão", "default")}
                                    value={motorSub.motor.supplyCurrentLimitAmps ?? ""}
                                    onChange={(e) => {
                                      const v = Number.parseInt(e.target.value, 10);
                                      const amps = Number.isFinite(v) ? Math.min(120, Math.max(1, v)) : undefined;
                                      updateSubsystem(motorSub.id, (prev) =>
                                        prev.motor
                                          ? { ...prev, motor: { ...prev.motor, supplyCurrentLimitAmps: amps } }
                                          : prev,
                                      );
                                    }}
                                  />
                                </Field>
                                <Field
                                  path={`subsystems.${motorSub.id}.protection.temperatureWarningC`}
                                  label={tr("Aviso de temperatura", "Temperature warning")}
                                >
                                  {num(pr.temperatureWarningC, (v) => setProt({ temperatureWarningC: v }), "°C", { step: 5, min: 0, max: 150, placeholder: "85" })}
                                </Field>
                                <Field
                                  path={`subsystems.${motorSub.id}.protection.nominalVoltage`}
                                  label={tr("Tensão nominal", "Nominal voltage")}
                                >
                                  {num(pr.nominalVoltage, (v) => setProt({ nominalVoltage: v }), "V", { step: 0.5, min: 6, max: 13, placeholder: "12" })}
                                </Field>
                                <Field
                                  path={`subsystems.${motorSub.id}.protection.outputMin`}
                                  label={tr("Saída mínima", "Min output")}
                                >
                                  {num(pr.outputMin, (v) => setProt({ outputMin: v }), "-1–0", { step: 0.05, min: -1, max: 0, placeholder: "-1" })}
                                </Field>
                                <Field
                                  path={`subsystems.${motorSub.id}.protection.outputMax`}
                                  label={tr("Saída máxima", "Max output")}
                                >
                                  {num(pr.outputMax, (v) => setProt({ outputMax: v }), "0–1", { step: 0.05, min: 0, max: 1, placeholder: "1" })}
                                </Field>
                              </div>
                              <Field
                                path={`subsystems.${motorSub.id}.protection.powerPriority`}
                                label={tr("Prioridade com bateria fraca", "Priority on low battery")}
                              >
                                <Select
                                  className="h-9 text-xs"
                                  value={pr.powerPriority ?? "HIGH"}
                                  onChange={(e) =>
                                    setProt({ powerPriority: e.target.value as "HIGH" | "NORMAL" | "LOW" })
                                  }
                                >
                                  <option value="HIGH">{tr("Alta — nunca reduz", "High — never reduced")}</option>
                                  <option value="NORMAL">{tr("Normal — reduz até 50%", "Normal — down to 50%")}</option>
                                  <option value="LOW">{tr("Baixa — reduz até 25%", "Low — down to 25%")}</option>
                                </Select>
                              </Field>
                            </div>
                          );
                        })()}

                        <div className="space-y-2.5 border-t border-hairline pt-3">
                          <Field
                            path={`subsystems.${motorSub.id}.selfTest.enabled`}
                            label={t("subsystems.selftest_enable")}
                            layout="row"
                          >
                            <Switch
                              checked={motorSub.selfTest.enabled}
                              onCheckedChange={(checked) =>
                                updateSubsystem(motorSub.id, (prev) =>
                                  prev.selfTest
                                    ? { ...prev, selfTest: { ...prev.selfTest, enabled: checked } }
                                    : prev,
                                )
                              }
                            />
                          </Field>
                          {motorSub.selfTest.enabled && (
                            <div className="grid grid-cols-2 gap-3">
                              <Field
                                path={`subsystems.${motorSub.id}.selfTest.output`}
                                label={t("subsystems.selftest_output")}
                              >
                                <UnitInput
                                  unit="%"
                                  type="number"
                                  step={0.05}
                                  min={-1}
                                  max={1}
                                  value={motorSub.selfTest.output}
                                  onChange={(e) =>
                                    updateSubsystem(motorSub.id, (prev) =>
                                      prev.selfTest
                                        ? {
                                            ...prev,
                                            selfTest: {
                                              ...prev.selfTest,
                                              output: Math.min(
                                                1,
                                                Math.max(-1, Number.parseFloat(e.target.value || "0.3") || 0.3),
                                              ),
                                            },
                                          }
                                        : prev,
                                    )
                                  }
                                />
                              </Field>
                              <Field
                                path={`subsystems.${motorSub.id}.selfTest.minVelocityRps`}
                                label={t("subsystems.selftest_min_rps")}
                              >
                                <UnitInput
                                  unit="RPS"
                                  type="number"
                                  step={0.5}
                                  min={0}
                                  value={motorSub.selfTest.minVelocityRps}
                                  onChange={(e) =>
                                    updateSubsystem(motorSub.id, (prev) =>
                                      prev.selfTest
                                        ? {
                                            ...prev,
                                            selfTest: {
                                              ...prev.selfTest,
                                              minVelocityRps: Math.max(
                                                0,
                                                Number.parseFloat(e.target.value || "5") || 5,
                                              ),
                                            },
                                          }
                                        : prev,
                                    )
                                  }
                                />
                              </Field>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                        </div>
                      );
                    })() : null}
                  </CardContent>

                  <CardFooter className="border-t border-hairline pt-4 flex-wrap">
                    <Button variant="secondary" size="md" onClick={onGoToStates}>
                      {tr("Configurar Estados (FSM)", "Configure States (FSM)")}
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="md" onClick={onGoToControls}>
                      {tr("Configurar Controles", "Configure Controls")}
                    </Button>
                  </CardFooter>
                </>
              )}
            </Card>

            {/* Right: Tabbed Code / Hardware Summary Card */}
            <Card className="h-[520px] flex flex-col overflow-hidden">
              <div className="flex border-b border-hairline bg-panel px-4 shrink-0">
                <button
                  type="button"
                  onClick={() => setRightTab("code")}
                  className={cn(
                    "border-b-2 px-4 py-3 text-sm font-medium transition-colors cursor-pointer",
                    rightTab === "code"
                      ? "border-accent-bright text-white bg-accent/35"
                      : "border-transparent text-slate-400 hover:text-white",
                  )}
                >
                  {tr("Código Java", "Java Code")}
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("summary")}
                  className={cn(
                    "border-b-2 px-4 py-3 text-sm font-medium transition-colors cursor-pointer",
                    rightTab === "summary"
                      ? "border-accent-bright text-white bg-accent/35"
                      : "border-transparent text-slate-400 hover:text-white",
                  )}
                >
                  Hardware &amp; CAN
                </button>
              </div>

              {rightTab === "code" ? (
                subJavaFiles.length === 0 ? (
                  <div
                    key="code-empty"
                    className="flex flex-1 items-center justify-center p-6 text-sm text-slate-400 animate-fade-in"
                  >
                    {tr("Selecione um subsistema para visualizar os arquivos Java gerados.", "Select a subsystem to view the generated Java files.")}
                  </div>
                ) : (
                  <div key="code" className="flex flex-1 flex-col min-h-0 animate-fade-in">
                    <div className="flex items-center gap-1.5 overflow-x-auto border-b border-hairline bg-void px-3 py-2 shrink-0">
                      {subJavaFiles.map((f, idx) => (
                        <button
                          key={f.path}
                          type="button"
                          onClick={() => setSelectedJavaIdx(idx)}
                          className={`rounded px-2.5 py-1 font-mono text-[11px] whitespace-nowrap cursor-pointer ${
                            (subJavaFiles[selectedJavaIdx] ? selectedJavaIdx === idx : idx === 0)
                              ? "bg-accent text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          {f.path.split("/").pop()}
                        </button>
                      ))}
                    </div>
                    {(subJavaFiles[selectedJavaIdx] ?? subJavaFiles[0]) && (
                      <CodeViewer
                        filePath={(subJavaFiles[selectedJavaIdx] ?? subJavaFiles[0]).path}
                        content={(subJavaFiles[selectedJavaIdx] ?? subJavaFiles[0]).content}
                        className="flex-1"
                      />
                    )}
                  </div>
                )
              ) : (
                <div key="summary" className="flex-1 overflow-auto p-4 animate-fade-in">
                  {project.subsystems.length === 0 ? (
                    <p className="text-sm text-slate-400 text-center py-8">
                      {tr("Nenhum subsistema configurado.", "No subsystems configured.")}
                    </p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-hairline text-slate-400 font-mono">
                        <tr>
                          <th className="py-2 pr-2">{tr("Nome", "Name")}</th>
                          <th className="py-2 px-2">{tr("Tipo", "Type")}</th>
                          <th className="py-2 px-2">Vendor</th>
                          <th className="py-2 px-2">CAN</th>
                          <th className="py-2 px-2">{tr("Limite", "Limit")}</th>
                          <th className="py-2 pl-2">{tr("Neutro", "Neutral")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline font-mono">
                        {project.drivetrain?.enabled && (
                          <tr
                            onClick={() => setSelectedSubsystemId("drivetrain")}
                            className="bg-sky-950/20 hover:bg-elevated cursor-pointer"
                          >
                            <td className="py-2.5 pr-2 font-sans font-medium text-sky-300">Drive</td>
                            <td className="py-2.5 px-2 text-slate-300">{project.drivetrain.type}</td>
                            <td className="py-2.5 px-2 text-slate-300">
                              {MOTOR_VENDOR_META[project.drivetrain.motorVendor]?.shortLabel ?? project.drivetrain.motorVendor}
                            </td>
                            <td className="py-2.5 px-2 text-accent-fg">
                              {project.drivetrain.gyro.type === "none"
                                ? tr("Sem IMU", "No IMU")
                                : project.drivetrain.gyro.type === "pigeon2"
                                  ? `Pigeon ${project.drivetrain.gyro.canId}`
                                  : project.drivetrain.gyro.type}
                            </td>
                            <td className="py-2.5 px-2 text-slate-300">
                              {project.drivetrain.currentLimitAmps}A
                            </td>
                            <td className="py-2.5 pl-2 text-slate-300">brake</td>
                          </tr>
                        )}
                        {project.subsystems.map((sub) => (
                          <tr
                            key={sub.id}
                            onClick={() => setSelectedSubsystemId(sub.id)}
                            className="hover:bg-elevated cursor-pointer"
                          >
                            <td className="py-2.5 pr-2 font-sans font-medium text-white">
                              {sub.name}
                            </td>
                            <td className="py-2.5 px-2 capitalize text-slate-300">{sub.type}</td>
                            <td className="py-2.5 px-2 text-slate-300">
                              {isLedSubsystem(sub)
                                ? sub.leds.driver
                                : getMotorVendorMeta(sub.motor?.vendor).shortLabel}
                            </td>
                            <td className="py-2.5 px-2 text-accent-fg">
                              {isLedSubsystem(sub)
                                ? sub.leds.driver === "candle"
                                  ? sub.leds.canId ?? 30
                                  : `PWM ${sub.leds.pwmPort ?? 0}`
                                : isPwmMotorVendor(sub.motor?.vendor)
                                  ? `PWM ${sub.motor?.pwmPort ?? 0}`
                                  : `CAN ${sub.motor?.canId ?? 0}`}
                            </td>
                            <td className="py-2.5 px-2 text-slate-300">
                              {isLedSubsystem(sub)
                                ? `${sub.leds.ledCount} LEDs`
                                : `${sub.motor?.currentLimitAmps ?? 40}A`}
                            </td>
                            <td className="py-2.5 pl-2 capitalize text-slate-300">
                              {isLedSubsystem(sub) ? "—" : sub.motor?.neutralMode}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </Card>
          </ResizableSplit>
        </div>
      </div>
    </div>
  );
}
