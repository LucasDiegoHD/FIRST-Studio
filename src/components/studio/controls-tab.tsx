"use client";

import React, { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp, ChevronDown, Code2, Cog, Compass, Gamepad2, Grid3X3, ImageDown, MapPin, Navigation, Plus, Radar, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Hint } from "@/components/ui/hint";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useProject } from "@/context/project-context";
import { getRebuilt2026Landmarks, round2 } from "@/lib/arena/rebuilt-2026";
import {
  autoPopulateCopilotInversions,
  ensureReverseRequestOnSubsystem,
  findOppositeSubsystemRequest,
} from "@/lib/fsm-operations";
import { requestToCommandMethod, toPascalCase } from "@/lib/generator/java-utils";
import {
  getPrimaryMotorAction,
  isMotorSubsystem,
  type PilotCondition,
  type SubsystemAction,
  type TeleopPathfindTarget,
  type XboxButton,
} from "@/lib/schema/ciprix-project";
import { CodeViewer } from "./code-viewer";
import { XboxControllerSvg, type MappedButtonInfo } from "./xbox-svg";

function isAnalogTrigger(btn?: XboxButton): boolean {
  return btn === "leftTrigger" || btn === "rightTrigger";
}

function formatReaction(action: SubsystemAction | undefined): { label: string; dir: number } {
  if (!action || action.type === "stop") return { label: "0%", dir: 0 };
  switch (action.type) {
    case "percentOutput": {
      const pct = Math.round(action.value * 100);
      return { label: pct > 0 ? `+${pct}%` : `${pct}%`, dir: action.value };
    }
    case "velocityRpm":
      return { label: `${Math.round(action.value)} RPM`, dir: action.value };
    case "positionDeg":
    case "smartPositionDeg":
      return { label: `${action.value}°`, dir: action.value === 0 ? 0 : 1 };
    case "positionRot":
    case "smartPositionRot":
      return { label: `${action.value} rot`, dir: action.value === 0 ? 0 : 1 };
  }
}

const XBOX_BUTTONS: { value: XboxButton; label: string; fullName: string }[] = [
  { value: "a", label: "A", fullName: "A Button" },
  { value: "b", label: "B", fullName: "B Button" },
  { value: "x", label: "X", fullName: "X Button" },
  { value: "y", label: "Y", fullName: "Y Button" },
  { value: "leftBumper", label: "LB", fullName: "Left Bumper" },
  { value: "rightBumper", label: "RB", fullName: "Right Bumper" },
  { value: "leftTrigger", label: "LT", fullName: "Left Trigger" },
  { value: "rightTrigger", label: "RT", fullName: "Right Trigger" },
  { value: "leftStick", label: "LS", fullName: "Left Stick Click (L3)" },
  { value: "rightStick", label: "RS", fullName: "Right Stick Click (R3)" },
  { value: "povUp", label: "D-Up", fullName: "D-Pad Up" },
  { value: "povDown", label: "D-Down", fullName: "D-Pad Down" },
  { value: "povLeft", label: "D-Left", fullName: "D-Pad Left" },
  { value: "povRight", label: "D-Right", fullName: "D-Pad Right" },
  { value: "start", label: "Start", fullName: "Menu (Start)" },
  { value: "back", label: "Back", fullName: "View (Back)" },
];

export function ControlsTab() {
  const { project, generatedFiles, updateProject, setActiveTab, t, tr } = useProject();
  const [port, setPort] = useState<"pilot" | "copilot">("pilot");
  const [selectedButton, setSelectedButton] = useState<XboxButton>("rightBumper");
  const [hoveredButton, setHoveredButton] = useState<XboxButton | null>(null);
  const [showJava, setShowJava] = useState(false);
  const [exportingCard, setExportingCard] = useState(false);
  const [openSec, setOpenSec] = useState({ drive: false, invert: false, adstar: false });
  const toggleSec = (k: keyof typeof openSec) => setOpenSec((s) => ({ ...s, [k]: !s[k] }));
  const secToggle = (k: keyof typeof openSec, icon: React.ReactNode, title: string) => (
    <button
      type="button"
      onClick={() => toggleSec(k)}
      aria-expanded={openSec[k]}
      className="flex items-center gap-2 cursor-pointer text-left"
    >
      <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${openSec[k] ? "" : "-rotate-90"}`} />
      {icon}
      <CardTitle className="text-base">{title}</CardTitle>
    </button>
  );
  const emptyState = (steps: [string, string]) => (
    <div className="rounded-lg border border-dashed border-line-strong bg-panel p-5 text-center">
      <Gamepad2 className="mx-auto h-8 w-8 text-accent-fg" />
      <ol className="mt-3 space-y-1.5 text-left text-[13px] text-slate-300 inline-block">
        <li>
          <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent font-mono text-[11px] text-white">1</span>
          {steps[0]}
        </li>
        <li>
          <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent font-mono text-[11px] text-white">2</span>
          {steps[1]}
        </li>
      </ol>
    </div>
  );
  const xboxSvgRef = useRef<SVGSVGElement | null>(null);

  const handleExportPitCard = async () => {
    const svgEl = xboxSvgRef.current;
    if (!svgEl) return;
    setExportingCard(true);
    try {
      const cloned = svgEl.cloneNode(true) as SVGSVGElement;
      cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const xml = new XMLSerializer().serializeToString(cloned);
      const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
      const svgUrl = URL.createObjectURL(svgBlob);

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = svgUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 1520;
      canvas.height = 980;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(svgUrl);
        return;
      }

      ctx.fillStyle = "#0b0f17";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = "#0f1624";
      ctx.fillRect(0, 0, canvas.width, 96);
      ctx.strokeStyle = "#22304a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 96);
      ctx.lineTo(canvas.width, 96);
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 30px sans-serif";
      const roleLabel = port === "pilot" ? tr("PILOTO (XBOX 0)", "DRIVER (XBOX 0)") : "COPILOTO (XBOX 1)";
      ctx.fillText(
        `${project.project.name || "FIRST Studio"} #${project.project.teamNumber} · ${roleLabel}`,
        48,
        58,
      );
      ctx.fillStyle = "#93c5fd";
      ctx.font = "18px monospace";
      ctx.textAlign = "right";
      ctx.fillText("FIRST Studio · Ciprix 2026.3.0", canvas.width - 48, 56);
      ctx.textAlign = "left";

      // SVG viewBox is 820x400: keep aspect ratio, centered in the 1360x770 area
      const drawH = (1360 * 400) / 820;
      ctx.drawImage(img, 80, 120 + (770 - drawH) / 2, 1360, drawH);
      URL.revokeObjectURL(svgUrl);

      const summary = Array.from(mappedButtons.entries())
        .map(([btn, info]) => {
          const short = XBOX_BUTTONS.find((b) => b.value === btn)?.label ?? btn;
          return `${short}: ${info.label}`;
        })
        .join("   |   ");

      ctx.fillStyle = "#0f1624";
      ctx.fillRect(0, 908, canvas.width, 72);
      ctx.strokeStyle = "#22304a";
      ctx.beginPath();
      ctx.moveTo(0, 908);
      ctx.lineTo(canvas.width, 908);
      ctx.stroke();

      ctx.fillStyle = "#cbd5e1";
      ctx.font = "16px monospace";
      ctx.fillText(summary || tr("Sem botões mapeados", "No buttons mapped"), 48, 950, canvas.width - 96);

      const pngUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = `${project.project.name || "first-studio"}-${port}-pit-card.png`;
      a.click();
    } finally {
      setExportingCard(false);
    }
  };

  const mappedButtons = useMemo(() => {
    const map = new Map<XboxButton, MappedButtonInfo>();
    if (port === "pilot") {
      project.controls.pilotPriority.forEach((p, idx) => {
        if (p.source !== "sensor" && p.button && !map.has(p.button)) {
          const thr =
            isAnalogTrigger(p.button) && p.triggerThreshold !== undefined
              ? ` (${Math.round(p.triggerThreshold * 100)}%)`
              : "";
          map.set(p.button, { label: `${p.request}${thr}`, priority: idx + 1 });
        }
      });
      if (project.drivetrain?.enabled) {
        const { resetGyroButton, toggleFieldOrientedButton } = project.drivetrain.controls;
        if (resetGyroButton && !map.has(resetGyroButton)) {
          map.set(resetGyroButton, { label: "Zero Gyro" });
        }
        if (toggleFieldOrientedButton && !map.has(toggleFieldOrientedButton)) {
          map.set(toggleFieldOrientedButton, { label: "Field/Robot" });
        }
      }
    } else {
      const hasInvertBtn = Boolean(project.controls.subsystemInvert?.button);
      for (const ov of project.controls.copilotOverrides) {
        if (!map.has(ov.button)) {
          const sub = project.subsystems.find((s) => s.id === ov.subsystemId);
          const thr =
            isAnalogTrigger(ov.button) && ov.triggerThreshold !== undefined
              ? ` (${Math.round(ov.triggerThreshold * 100)}%)`
              : "";
          const invSuffix =
            hasInvertBtn && ov.invertedRequest && ov.invertedRequest !== ov.request
              ? ` ⇄ ${ov.invertedRequest}`
              : "";
          map.set(ov.button, { label: `${sub?.name ?? "?"}.${ov.request}${invSuffix}${thr}` });
        }
      }
    }
    const subInvert = project.controls.subsystemInvert;
    if (subInvert?.button && (subInvert.controller ?? "copilot") === port && !map.has(subInvert.button)) {
      const thr =
        isAnalogTrigger(subInvert.button) && subInvert.triggerThreshold !== undefined
          ? ` (${Math.round(subInvert.triggerThreshold * 100)}%)`
          : "";
      map.set(subInvert.button, { label: `Inverter Subs${thr}` });
    }
    if (project.drivetrain?.enabled) {
      for (const tp of project.drivetrain.teleopPathfinding ?? []) {
        if (tp.controller === port && !map.has(tp.button)) {
          map.set(tp.button, { label: `AD*: ${tp.name}` });
        }
      }
    }
    return map;
  }, [port, project.controls, project.subsystems, project.drivetrain]);

  const movePilot = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= project.controls.pilotPriority.length) return;
    updateProject((prev) => {
      const next = [...prev.controls.pilotPriority];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, controls: { ...prev.controls, pilotPriority: next } };
    });
  };

  const quickBindPilot = (request: string) => {
    updateProject((prev) => {
      const existingIdx = prev.controls.pilotPriority.findIndex(
        (p) => p.source !== "sensor" && p.button === selectedButton,
      );
      if (existingIdx >= 0) {
        return {
          ...prev,
          controls: {
            ...prev.controls,
            pilotPriority: prev.controls.pilotPriority.map((item, idx) =>
              idx === existingIdx ? { ...item, request } : item,
            ),
          },
        };
      }
      return {
        ...prev,
        controls: {
          ...prev.controls,
          pilotPriority: [
            ...prev.controls.pilotPriority,
            { id: `pilot-${Date.now()}`, source: "button", button: selectedButton, request },
          ],
        },
      };
    });
  };

  const quickBindCopilot = (subsystemId: string, request: string) => {
    updateProject((prev) => {
      const invertActive = Boolean(prev.controls.subsystemInvert?.button);
      let nextSubsystems = prev.subsystems;
      let autoInv: string | undefined;
      if (invertActive) {
        const subIdx = prev.subsystems.findIndex((s) => s.id === subsystemId);
        const sub = subIdx >= 0 ? prev.subsystems[subIdx] : undefined;
        if (sub && isMotorSubsystem(sub)) {
          const res = ensureReverseRequestOnSubsystem(sub, request);
          autoInv = res.reverseRequest;
          if (res.subsystem !== sub) {
            nextSubsystems = prev.subsystems.map((s, i) => (i === subIdx ? res.subsystem : s));
          }
        }
      }
      const existingIdx = prev.controls.copilotOverrides.findIndex(
        (ov) => ov.button === selectedButton,
      );
      if (existingIdx >= 0) {
        return {
          ...prev,
          subsystems: nextSubsystems,
          controls: {
            ...prev.controls,
            copilotOverrides: prev.controls.copilotOverrides.map((item, idx) =>
              idx === existingIdx
                ? {
                    ...item,
                    subsystemId,
                    request,
                    ...(invertActive ? { invertedRequest: autoInv } : {}),
                  }
                : item,
            ),
          },
        };
      }
      return {
        ...prev,
        subsystems: nextSubsystems,
        controls: {
          ...prev.controls,
          copilotOverrides: [
            ...prev.controls.copilotOverrides,
            {
              id: `copilot-${Date.now()}`,
              button: selectedButton,
              subsystemId,
              request,
              ...(invertActive && autoInv ? { invertedRequest: autoInv } : {}),
            },
          ],
        },
      };
    });
  };

  const motorSubsystems = useMemo(
    () => project.subsystems.filter(isMotorSubsystem),
    [project.subsystems],
  );
  const sensorOwners = useMemo(
    () => project.subsystems.filter((s) => (s.sensors?.length ?? 0) > 0),
    [project.subsystems],
  );
  const zones = useMemo(() => project.zones ?? [], [project.zones]);

  const liveReaction = useMemo(() => {
    if (port === "pilot") {
      const pilotMatch = project.controls.pilotPriority.find(
        (p) => p.source !== "sensor" && p.button === selectedButton,
      );
      if (!pilotMatch) return null;
      const robotState =
        project.superstructure.bindings.find((b) => b.request === pilotMatch.request)?.entryState ??
        project.superstructure.initialState;
      const firstSub = motorSubsystems[0];
      if (!firstSub) {
        return { summary: `${pilotMatch.request} → ${robotState}`, pct: 0 };
      }
      const subReq =
        project.superstructure.stateActions[robotState]?.[firstSub.id] ??
        firstSub.fsm.initialRequest;
      const stName =
        firstSub.fsm.bindings.find((b) => b.request === subReq)?.goalState ??
        firstSub.fsm.initialState;
      const stObj = firstSub.fsm.states.find((s) => s.name === stName);
      const reaction = formatReaction(getPrimaryMotorAction(stObj));
      return {
        summary: `${pilotMatch.request} → ${firstSub.name}: ${stName} (${reaction.label})`,
        pct: reaction.dir,
      };
    }

    const copilotMatch = project.controls.copilotOverrides.find((ov) => ov.button === selectedButton);
    if (!copilotMatch) return null;
    const sub = motorSubsystems.find((s) => s.id === copilotMatch.subsystemId);
    if (!sub) return null;
    const stName =
      sub.fsm.bindings.find((b) => b.request === copilotMatch.request)?.goalState ??
      sub.fsm.initialState;
    const stObj = sub.fsm.states.find((s) => s.name === stName);
    const reaction = formatReaction(getPrimaryMotorAction(stObj));
    return {
      summary: `${sub.name}.${copilotMatch.request} → ${stName} (${reaction.label})`,
      pct: reaction.dir,
    };
  }, [port, selectedButton, project, motorSubsystems]);

  const copilotChoices = useMemo(
    () =>
      motorSubsystems.flatMap((sub) =>
        sub.fsm.requests.map((req) => ({
          subsystemId: sub.id,
          subsystemName: sub.name,
          request: req,
        })),
      ),
    [motorSubsystems],
  );

  const previewFile = useMemo(() => {
    const targetName =
      port === "pilot" ? "SuperStructureCommands.java" : "RobotContainer.java";
    return generatedFiles.find((f) => f.path.endsWith(targetName)) ?? generatedFiles[0];
  }, [port, generatedFiles]);

  const selectedBtnMeta = XBOX_BUTTONS.find((b) => b.value === selectedButton);
  const currentPilotRule = project.controls.pilotPriority.find(
    (p) => p.source !== "sensor" && p.button === selectedButton,
  );
  const currentCopilotRule = project.controls.copilotOverrides.find(
    (ov) => ov.button === selectedButton,
  );

  const portSwitcher = (
    <div className="flex items-center gap-1.5 rounded-lg border border-hairline bg-panel p-1">
      <button
        type="button"
        onClick={() => setPort("pilot")}
        className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-[13px] font-medium cursor-pointer transition-all ${
          port === "pilot"
            ? "bg-accent border border-accent-bright/70 text-white shadow-sm"
            : "border border-transparent text-slate-400 hover:text-white"
        }`}
      >
        <Gamepad2 className="h-4 w-4" />
        <span>{t("controls.pilot_title")}</span>
        <Badge variant={port === "pilot" ? "default" : "secondary"} className="px-1.5 py-0 text-[11px]">
          {project.controls.pilotPriority.length}
        </Badge>
      </button>
      <button
        type="button"
        onClick={() => setPort("copilot")}
        className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-[13px] font-medium cursor-pointer transition-all ${
          port === "copilot"
            ? "bg-accent border border-accent-bright/70 text-white shadow-sm"
            : "border border-transparent text-slate-400 hover:text-white"
        }`}
      >
        <Gamepad2 className="h-4 w-4" />
        <span>{t("controls.copilot_title")}</span>
        <Badge
          variant={port === "copilot" ? "default" : "secondary"}
          className="px-1.5 py-0 text-[11px]"
        >
          {project.controls.copilotOverrides.length}
        </Badge>
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("Controles do Xbox", "Xbox Controls")}
        description={tr("Clique nos botões do controle para mapear comandos do piloto e overrides do copiloto.", "Click the controller buttons to map driver commands and co-driver overrides.")}
        actions={portSwitcher}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Interactive Stage: Xbox Series X + Quick-Bind Dock */}
        <Card data-tour="controls-editor" className="xl:col-span-7 overflow-hidden bg-studio-glow xl:sticky xl:top-4">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-hairline bg-panel/80 py-4">
            <CardTitle className="text-lg">
              {port === "pilot" ? tr("Controle do Piloto (Port 0)", "Driver Controller (Port 0)") : tr("Controle do Copiloto (Port 1)", "Co-driver Controller (Port 1)")}
            </CardTitle>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleExportPitCard}
                  disabled={exportingCard}
                  className="h-8 px-2.5 text-xs"
                >
                  <ImageDown className="h-3.5 w-3.5" />
                  <span>{exportingCard ? t("controls.pit_card_exporting") : t("controls.pit_card")}</span>
                </Button>
                <Hint hintKey="btn.pit_card" />
              </div>
              <Badge variant="outline">
                {port === "pilot" ? "SuperStructureCommands" : "@AutoCommandFactory"}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-3 p-4">
            <div className="flex items-center justify-center">
              <XboxControllerSvg
                svgRef={xboxSvgRef}
                mappedButtons={mappedButtons}
                selectedButton={selectedButton}
                hoveredButton={hoveredButton}
                onSelectButton={setSelectedButton}
                onHoverButton={setHoveredButton}
              />
            </div>

            {/* Interactive Quick-Bind + Live Reaction Dock */}
            <div className="rounded-xl border border-line-hover bg-panel/95 p-4 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-md border border-accent-border bg-accent px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
                    {selectedBtnMeta?.label ?? selectedButton}
                  </span>
                  <span className="text-[13px] text-slate-300">{selectedBtnMeta?.fullName}</span>
                </div>

                {liveReaction ? (
                  <div className="flex items-center gap-2 rounded-md border border-line-hover bg-void px-3 py-1 font-mono text-xs text-accent-fg">
                    <Cog
                      className={`h-3.5 w-3.5 ${
                        liveReaction.pct > 0
                          ? "text-accent-bright animate-motor-cw"
                          : liveReaction.pct < 0
                            ? "text-accent-bright animate-motor-ccw"
                            : "text-slate-500"
                      }`}
                    />
                    <span>{liveReaction.summary}</span>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">
                    {tr("Clique num comando abaixo para vincular", "Click a command below to bind it")}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {port === "pilot"
                  ? project.superstructure.requests.map((req) => {
                      const active = currentPilotRule?.request === req;
                      return (
                        <button
                          key={req}
                          type="button"
                          onClick={() => quickBindPilot(req)}
                          className={`rounded-md border px-3 py-1.5 font-mono text-xs transition-all cursor-pointer ${
                            active
                              ? "border-accent-bright bg-accent text-white"
                              : "border-line-strong bg-void text-slate-300 hover:border-accent-border hover:text-white"
                          }`}
                        >
                          {active ? "✓ " : "+ "}
                          {req}
                        </button>
                      );
                    })
                  : copilotChoices.map((choice) => {
                      const active =
                        currentCopilotRule?.subsystemId === choice.subsystemId &&
                        currentCopilotRule?.request === choice.request;
                      return (
                        <button
                          key={`${choice.subsystemId}-${choice.request}`}
                          type="button"
                          onClick={() => quickBindCopilot(choice.subsystemId, choice.request)}
                          className={`rounded-md border px-3 py-1.5 font-mono text-xs transition-all cursor-pointer ${
                            active
                              ? "border-accent-bright bg-accent text-white"
                              : "border-line-strong bg-void text-slate-300 hover:border-accent-border hover:text-white"
                          }`}
                        >
                          {active ? "✓ " : "+ "}
                          {choice.subsystemName}.{choice.request}
                        </button>
                      );
                    })}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right Column: Priority / Override Rules + Drivetrain Sticks + On-Demand Java Card */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          {port === "pilot" && project.drivetrain?.enabled && (
            <Card className="order-2">
              <CardHeader className={`flex-row items-center justify-between space-y-0 border-hairline py-3 ${openSec.drive ? "border-b" : ""}`}>
                {secToggle("drive", <Compass className="h-4 w-4 text-sky-400" />, tr("Tração (Sticks do Piloto)", "Drivetrain (Driver Sticks)"))}
                <Badge variant="outline">{project.drivetrain.type}</Badge>
              </CardHeader>
              {openSec.drive && (
              <CardContent className="space-y-3 pt-4 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-hairline bg-panel p-2.5 font-mono">
                  <div>
                    <p className="text-[10px] text-slate-400">LEFT STICK</p>
                    <p className="text-slate-200">{tr("Translação X/Y", "X/Y Translation")}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-400">RIGHT STICK</p>
                    <p className="text-slate-200">
                      {project.drivetrain.assistants.headingStickRotation
                        ? "HeadingStick"
                        : tr("Rotação Omega", "Omega Rotation")}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field path="drivetrain.controls.resetGyroButton" label={tr("Zerar Gyro", "Zero Gyro")}>
                    <Select
                      className="h-8 text-xs font-mono"
                      value={project.drivetrain.controls.resetGyroButton ?? ""}
                      onChange={(e) =>
                        updateProject((prev) =>
                          prev.drivetrain
                            ? {
                                ...prev,
                                drivetrain: {
                                  ...prev.drivetrain,
                                  controls: {
                                    ...prev.drivetrain.controls,
                                    resetGyroButton: (e.target.value || undefined) as
                                      | XboxButton
                                      | undefined,
                                  },
                                },
                              }
                            : prev,
                        )
                      }
                    >
                      <option value="">{tr("(Nenhum)", "(None)")}</option>
                      {XBOX_BUTTONS.map((btn) => (
                        <option key={btn.value} value={btn.value}>
                          {btn.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    path="drivetrain.controls.toggleFieldOrientedButton"
                    label="Field / Robot"
                  >
                    <Select
                      className="h-8 text-xs font-mono"
                      value={project.drivetrain.controls.toggleFieldOrientedButton ?? ""}
                      onChange={(e) =>
                        updateProject((prev) =>
                          prev.drivetrain
                            ? {
                                ...prev,
                                drivetrain: {
                                  ...prev.drivetrain,
                                  controls: {
                                    ...prev.drivetrain.controls,
                                    toggleFieldOrientedButton: (e.target.value || undefined) as
                                      | XboxButton
                                      | undefined,
                                  },
                                },
                              }
                            : prev,
                        )
                      }
                    >
                      <option value="">{tr("(Nenhum)", "(None)")}</option>
                      {XBOX_BUTTONS.map((btn) => (
                        <option key={btn.value} value={btn.value}>
                          {btn.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </CardContent>
              )}
            </Card>
          )}
          <Card className="order-1">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-hairline pb-3">
              <div>
                <CardTitle className="text-lg">
                  {port === "pilot" ? t("controls.pilot_title") : t("controls.copilot_title")}
                </CardTitle>
              </div>
              <div className="flex items-center gap-2">
                {port === "pilot" && sensorOwners.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => {
                      const firstOwner = sensorOwners[0];
                      const firstSensor = firstOwner?.sensors?.[0];
                      if (!firstOwner || !firstSensor) return;
                      updateProject((prev) => ({
                        ...prev,
                        controls: {
                          ...prev.controls,
                          pilotPriority: [
                            ...prev.controls.pilotPriority,
                            {
                              id: `pilot-sensor-${Date.now().toString(36)}`,
                              source: "sensor",
                              sensorOwnerId: firstOwner.id,
                              sensorId: firstSensor.id,
                              sensorTrigger: "whileTrue",
                              request: prev.superstructure.requests[0] ?? "IDLE",
                            },
                          ],
                        },
                      }));
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 text-cyan-300" />
                    Sensor
                  </Button>
                )}
                {port === "pilot" && zones.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => {
                      const firstZone = zones[0];
                      if (!firstZone) return;
                      updateProject((prev) => ({
                        ...prev,
                        controls: {
                          ...prev.controls,
                          pilotPriority: [
                            ...prev.controls.pilotPriority,
                            {
                              id: `pilot-zone-${Date.now().toString(36)}`,
                              source: "zone",
                              zoneId: firstZone.id,
                              zoneTrigger: "inZone",
                              request: prev.superstructure.requests[0] ?? "IDLE",
                            },
                          ],
                        },
                      }));
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 text-emerald-300" />
                    {tr("Zona", "Zone")}
                  </Button>
                )}
                <Badge
                  variant="outline"
                  title={
                    port === "pilot"
                      ? tr("A regra mais acima na lista tem prioridade quando várias estão ativas.", "The rule higher in the list wins when several are active.")
                      : tr("Executa enquanto o botão estiver pressionado.", "Runs while the button is held.")
                  }
                >
                  {port === "pilot" ? tr("prioridade", "priority") : "whileTrue()"}
                </Badge>
                <Button
                  size="sm"
                  variant={showJava ? "secondary" : "outline"}
                  onClick={() => setShowJava((v) => !v)}
                  className="h-8 px-2.5 text-xs"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {showJava ? tr("Ocultar Java", "Hide Java") : tr("Ver Java", "View Java")}
                </Button>
              </div>
            </CardHeader>

            <CardContent key={port} className="pt-4 animate-fade-in">
              {port === "pilot" ? (
                project.controls.pilotPriority.length === 0 ? (
                  emptyState([
                    tr("Clique num botão do controle ao lado.", "Click a button on the controller."),
                    tr("Escolha um comando (+ IDLE, + INTAKING…) abaixo do controle para vinculá-lo.", "Pick a command (+ IDLE, + INTAKING…) below the controller to bind it."),
                  ])
                ) : (
                  <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
                    {project.controls.pilotPriority.map((rule, idx) => {
                      const isSensor = rule.source === "sensor";
                      const isZone = rule.source === "zone";
                      const isButton = !isSensor && !isZone;
                      const ruleButton = rule.button ?? "a";
                      const selectedOwner = sensorOwners.find((s) => s.id === rule.sensorOwnerId);
                      return (
                        <div
                          key={rule.id}
                          onClick={() => {
                            if (isButton && rule.button) setSelectedButton(rule.button);
                          }}
                          onMouseEnter={() => {
                            if (isButton && rule.button) setHoveredButton(rule.button);
                          }}
                          onMouseLeave={() => setHoveredButton(null)}
                          className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2.5 transition-all cursor-pointer ${
                            isButton && selectedButton === rule.button
                              ? "border-accent-bright bg-elevated"
                              : isButton && hoveredButton === rule.button
                                ? "border-accent-border bg-[#152036]"
                                : "border-hairline bg-panel hover:border-accent-border"
                          }`}
                        >
                          <span className="rounded bg-accent px-2 py-0.5 font-mono text-[11px] text-accent-fg">
                            #{idx + 1}
                          </span>
                          {isZone ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex flex-1 flex-wrap items-center gap-1.5"
                            >
                              <MapPin className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                              <Select
                                className="h-8 w-32 font-mono text-[11px]"
                                value={rule.zoneId ?? ""}
                                onChange={(e) =>
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      pilotPriority: prev.controls.pilotPriority.map((item) =>
                                        item.id === rule.id
                                          ? { ...item, zoneId: e.target.value }
                                          : item,
                                      ),
                                    },
                                  }))
                                }
                              >
                                {zones.map((z) => (
                                  <option key={z.id} value={z.id}>
                                    {z.name}
                                  </option>
                                ))}
                              </Select>
                              <Select
                                className="h-8 w-28 font-mono text-[11px]"
                                value={rule.zoneTrigger ?? "inZone"}
                                onChange={(e) =>
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      pilotPriority: prev.controls.pilotPriority.map((item) =>
                                        item.id === rule.id
                                          ? {
                                              ...item,
                                              zoneTrigger: e.target.value as
                                                | "inZone"
                                                | "enteredZone"
                                                | "leftZone",
                                            }
                                          : item,
                                      ),
                                    },
                                  }))
                                }
                              >
                                <option value="inZone">inZone</option>
                                <option value="enteredZone">enteredZone</option>
                                <option value="leftZone">leftZone</option>
                              </Select>
                            </div>
                          ) : isSensor ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex flex-1 flex-wrap items-center gap-1.5"
                            >
                              <Radar className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                              <Select
                                className="h-8 w-28 font-mono text-[11px]"
                                value={rule.sensorOwnerId ?? ""}
                                onChange={(e) => {
                                  const nextOwner = sensorOwners.find(
                                    (s) => s.id === e.target.value,
                                  );
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      pilotPriority: prev.controls.pilotPriority.map((item) =>
                                        item.id === rule.id
                                          ? {
                                              ...item,
                                              sensorOwnerId: e.target.value,
                                              sensorId: nextOwner?.sensors?.[0]?.id,
                                            }
                                          : item,
                                      ),
                                    },
                                  }));
                                }}
                              >
                                {sensorOwners.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </Select>
                              <Select
                                className="h-8 w-28 font-mono text-[11px]"
                                value={rule.sensorId ?? ""}
                                onChange={(e) =>
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      pilotPriority: prev.controls.pilotPriority.map((item) =>
                                        item.id === rule.id
                                          ? { ...item, sensorId: e.target.value }
                                          : item,
                                      ),
                                    },
                                  }))
                                }
                              >
                                {(selectedOwner?.sensors ?? []).map((sen) => (
                                  <option key={sen.id} value={sen.id}>
                                    {sen.name}
                                  </option>
                                ))}
                              </Select>
                              <Select
                                className="h-8 w-24 font-mono text-[11px]"
                                value={rule.sensorTrigger ?? "whileTrue"}
                                onChange={(e) =>
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      pilotPriority: prev.controls.pilotPriority.map((item) =>
                                        item.id === rule.id
                                          ? {
                                              ...item,
                                              sensorTrigger: e.target.value as
                                                | "whileTrue"
                                                | "onTrue"
                                                | "whileFalse"
                                                | "onFalse",
                                            }
                                          : item,
                                      ),
                                    },
                                  }))
                                }
                              >
                                <option value="whileTrue">whileTrue</option>
                                <option value="onTrue">onTrue</option>
                                <option value="whileFalse">whileFalse</option>
                                <option value="onFalse">onFalse</option>
                              </Select>
                            </div>
                          ) : (
                            <Select
                              className="w-24 h-8 font-mono text-xs"
                              value={ruleButton}
                              onChange={(e) => {
                                const nextBtn = e.target.value as XboxButton;
                                updateProject((prev) => ({
                                  ...prev,
                                  controls: {
                                    ...prev.controls,
                                    pilotPriority: prev.controls.pilotPriority.map((item) =>
                                      item.id === rule.id
                                        ? {
                                            ...item,
                                            button: nextBtn,
                                            triggerThreshold: isAnalogTrigger(nextBtn)
                                              ? item.triggerThreshold
                                              : undefined,
                                          }
                                        : item,
                                    ),
                                  },
                                }));
                              }}
                            >
                              {XBOX_BUTTONS.map((btn) => (
                                <option key={btn.value} value={btn.value}>
                                  {btn.label}
                                </option>
                              ))}
                            </Select>
                          )}
                          <span className="font-mono text-xs text-slate-500">→</span>
                          <Select
                            className="flex-1 min-w-[90px] font-mono h-8 text-xs"
                            value={rule.request}
                            onChange={(e) =>
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  pilotPriority: prev.controls.pilotPriority.map((item) =>
                                    item.id === rule.id ? { ...item, request: e.target.value } : item,
                                  ),
                                },
                              }))
                            }
                          >
                            {project.superstructure.requests.map((req) => (
                              <option key={req} value={req}>
                                {req}
                              </option>
                            ))}
                          </Select>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={tr("Subir prioridade", "Raise priority")}
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              movePilot(idx, -1);
                            }}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            title={tr("Baixar prioridade", "Lower priority")}
                            disabled={idx === project.controls.pilotPriority.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              movePilot(idx, 1);
                            }}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            title={tr("Adicionar condição extra (E lógico): a regra só dispara se esta condição também for verdadeira", "Add extra condition (logical AND): the rule only fires if this condition is also true")}
                            onClick={(e) => {
                              e.stopPropagation();
                              const firstOwner = sensorOwners[0];
                              const firstSensor = firstOwner?.sensors?.[0];
                              const firstZone = zones[0];
                              const nextCond: PilotCondition =
                                firstOwner && firstSensor
                                  ? {
                                      id: `cond-${Date.now().toString(36)}`,
                                      kind: "sensor",
                                      sensorOwnerId: firstOwner.id,
                                      sensorId: firstSensor.id,
                                      negated: true,
                                    }
                                  : firstZone
                                    ? {
                                        id: `cond-${Date.now().toString(36)}`,
                                        kind: "zone",
                                        zoneId: firstZone.id,
                                      }
                                    : {
                                        id: `cond-${Date.now().toString(36)}`,
                                        kind: "button",
                                        button: "leftBumper",
                                      };
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  pilotPriority: prev.controls.pilotPriority.map((item) =>
                                    item.id === rule.id
                                      ? {
                                          ...item,
                                          andConditions: [...(item.andConditions ?? []), nextCond],
                                        }
                                      : item,
                                  ),
                                },
                              }));
                            }}
                          >
                            + {tr("Condição", "Condition")}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  pilotPriority: prev.controls.pilotPriority.filter(
                                    (p) => p.id !== rule.id,
                                  ),
                                },
                              }));
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                          </Button>
                          {(rule.andConditions ?? []).length > 0 && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="basis-full space-y-1.5 border-t border-hairline/70 pt-2 mt-0.5"
                            >
                              {(rule.andConditions ?? []).map((cond, cIdx) => {
                                const condOwner =
                                  cond.kind === "sensor"
                                    ? sensorOwners.find((s) => s.id === cond.sensorOwnerId)
                                    : undefined;
                                return (
                                  <div
                                    key={cond.id}
                                    className="flex flex-wrap items-center gap-1.5 text-[11px]"
                                  >
                                    <span
                                      title={tr("E lógico: também precisa ser verdadeiro", "Logical AND: must also be true")}
                                      className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300"
                                    >
                                      {tr("E", "AND")}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateProject((prev) => ({
                                          ...prev,
                                          controls: {
                                            ...prev.controls,
                                            pilotPriority: prev.controls.pilotPriority.map((item) =>
                                              item.id === rule.id
                                                ? {
                                                    ...item,
                                                    andConditions: (item.andConditions ?? []).map(
                                                      (c, i) =>
                                                        i === cIdx
                                                          ? { ...c, negated: !c.negated }
                                                          : c,
                                                    ),
                                                  }
                                                : item,
                                            ),
                                          },
                                        }))
                                      }
                                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                                        cond.negated
                                          ? "border-rose-500/60 bg-rose-500/15 text-rose-300"
                                          : "border-line-strong bg-void text-slate-400"
                                      }`}
                                    >
                                      {cond.negated ? tr("NÃO (!)", "NOT (!)") : tr("SIM", "YES")}
                                    </button>
                                    <Select
                                      className="h-7 w-24 font-mono text-[11px]"
                                      value={cond.kind}
                                      onChange={(e) => {
                                        const nextKind = e.target.value as PilotCondition["kind"];
                                        const firstOwner = sensorOwners[0];
                                        const firstSensor = firstOwner?.sensors?.[0];
                                        const firstZone = zones[0];
                                        const replacement: PilotCondition =
                                          nextKind === "sensor" && firstOwner && firstSensor
                                            ? {
                                                id: cond.id,
                                                kind: "sensor",
                                                sensorOwnerId: firstOwner.id,
                                                sensorId: firstSensor.id,
                                                negated: cond.negated,
                                              }
                                            : nextKind === "zone" && firstZone
                                              ? {
                                                  id: cond.id,
                                                  kind: "zone",
                                                  zoneId: firstZone.id,
                                                  negated: cond.negated,
                                                }
                                              : {
                                                  id: cond.id,
                                                  kind: "button",
                                                  button: "leftBumper",
                                                  negated: cond.negated,
                                                };
                                        updateProject((prev) => ({
                                          ...prev,
                                          controls: {
                                            ...prev.controls,
                                            pilotPriority: prev.controls.pilotPriority.map((item) =>
                                              item.id === rule.id
                                                ? {
                                                    ...item,
                                                    andConditions: (item.andConditions ?? []).map(
                                                      (c, i) => (i === cIdx ? replacement : c),
                                                    ),
                                                  }
                                                : item,
                                            ),
                                          },
                                        }));
                                      }}
                                    >
                                      <option value="button">{tr("Botão", "Button")}</option>
                                      {sensorOwners.length > 0 && (
                                        <option value="sensor">Sensor</option>
                                      )}
                                      {zones.length > 0 && <option value="zone">{tr("Zona", "Zone")}</option>}
                                    </Select>

                                    {cond.kind === "button" && (
                                      <Select
                                        className="h-7 w-24 font-mono text-[11px]"
                                        value={cond.button}
                                        onChange={(e) =>
                                          updateProject((prev) => ({
                                            ...prev,
                                            controls: {
                                              ...prev.controls,
                                              pilotPriority: prev.controls.pilotPriority.map(
                                                (item) =>
                                                  item.id === rule.id
                                                    ? {
                                                        ...item,
                                                        andConditions: (
                                                          item.andConditions ?? []
                                                        ).map((c, i) =>
                                                          i === cIdx && c.kind === "button"
                                                            ? {
                                                                ...c,
                                                                button: e.target
                                                                  .value as XboxButton,
                                                              }
                                                            : c,
                                                        ),
                                                      }
                                                    : item,
                                              ),
                                            },
                                          }))
                                        }
                                      >
                                        {XBOX_BUTTONS.map((btn) => (
                                          <option key={btn.value} value={btn.value}>
                                            {btn.label}
                                          </option>
                                        ))}
                                      </Select>
                                    )}

                                    {cond.kind === "sensor" && (
                                      <>
                                        <Select
                                          className="h-7 w-24 font-mono text-[11px]"
                                          value={cond.sensorOwnerId}
                                          onChange={(e) => {
                                            const nextOwner = sensorOwners.find(
                                              (s) => s.id === e.target.value,
                                            );
                                            updateProject((prev) => ({
                                              ...prev,
                                              controls: {
                                                ...prev.controls,
                                                pilotPriority: prev.controls.pilotPriority.map(
                                                  (item) =>
                                                    item.id === rule.id
                                                      ? {
                                                          ...item,
                                                          andConditions: (
                                                            item.andConditions ?? []
                                                          ).map((c, i) =>
                                                            i === cIdx && c.kind === "sensor"
                                                              ? {
                                                                  ...c,
                                                                  sensorOwnerId: e.target.value,
                                                                  sensorId:
                                                                    nextOwner?.sensors?.[0]?.id ??
                                                                    "",
                                                                }
                                                              : c,
                                                          ),
                                                        }
                                                      : item,
                                                ),
                                              },
                                            }));
                                          }}
                                        >
                                          {sensorOwners.map((s) => (
                                            <option key={s.id} value={s.id}>
                                              {s.name}
                                            </option>
                                          ))}
                                        </Select>
                                        <Select
                                          className="h-7 w-24 font-mono text-[11px]"
                                          value={cond.sensorId}
                                          onChange={(e) =>
                                            updateProject((prev) => ({
                                              ...prev,
                                              controls: {
                                                ...prev.controls,
                                                pilotPriority: prev.controls.pilotPriority.map(
                                                  (item) =>
                                                    item.id === rule.id
                                                      ? {
                                                          ...item,
                                                          andConditions: (
                                                            item.andConditions ?? []
                                                          ).map((c, i) =>
                                                            i === cIdx && c.kind === "sensor"
                                                              ? { ...c, sensorId: e.target.value }
                                                              : c,
                                                          ),
                                                        }
                                                      : item,
                                                ),
                                              },
                                            }))
                                          }
                                        >
                                          {(condOwner?.sensors ?? []).map((sen) => (
                                            <option key={sen.id} value={sen.id}>
                                              {sen.name}
                                            </option>
                                          ))}
                                        </Select>
                                      </>
                                    )}

                                    {cond.kind === "zone" && (
                                      <Select
                                        className="h-7 w-28 font-mono text-[11px]"
                                        value={cond.zoneId}
                                        onChange={(e) =>
                                          updateProject((prev) => ({
                                            ...prev,
                                            controls: {
                                              ...prev.controls,
                                              pilotPriority: prev.controls.pilotPriority.map(
                                                (item) =>
                                                  item.id === rule.id
                                                    ? {
                                                        ...item,
                                                        andConditions: (
                                                          item.andConditions ?? []
                                                        ).map((c, i) =>
                                                          i === cIdx && c.kind === "zone"
                                                            ? { ...c, zoneId: e.target.value }
                                                            : c,
                                                        ),
                                                      }
                                                    : item,
                                              ),
                                            },
                                          }))
                                        }
                                      >
                                        {zones.map((z) => (
                                          <option key={z.id} value={z.id}>
                                            {z.name}
                                          </option>
                                        ))}
                                      </Select>
                                    )}

                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      className="h-6 w-6 ml-auto"
                                      onClick={() =>
                                        updateProject((prev) => ({
                                          ...prev,
                                          controls: {
                                            ...prev.controls,
                                            pilotPriority: prev.controls.pilotPriority.map((item) =>
                                              item.id === rule.id
                                                ? {
                                                    ...item,
                                                    andConditions: (
                                                      item.andConditions ?? []
                                                    ).filter((_, i) => i !== cIdx),
                                                  }
                                                : item,
                                            ),
                                          },
                                        }))
                                      }
                                    >
                                      <Trash2 className="h-3 w-3 text-rose-400" />
                                    </Button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {isButton && isAnalogTrigger(ruleButton) && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex basis-full items-center gap-2 border-t border-hairline/70 pt-2 mt-0.5 text-[11px] text-slate-300"
                            >
                              <span className="font-mono text-[10px] uppercase text-slate-400 shrink-0">
                                {tr("Gatilho ≥", "Trigger ≥")}
                              </span>
                              <input
                                type="range"
                                min={5}
                                max={100}
                                step={5}
                                value={Math.round((rule.triggerThreshold ?? 0.5) * 100)}
                                onChange={(e) => {
                                  const thr = Math.round(Number.parseInt(e.target.value, 10)) / 100;
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      pilotPriority: prev.controls.pilotPriority.map((item) =>
                                        item.id === rule.id ? { ...item, triggerThreshold: thr } : item,
                                      ),
                                    },
                                  }));
                                }}
                                className="flex-1"
                              />
                              <span className="w-20 text-right font-mono text-[11px] text-accent-fg shrink-0">
                                {Math.round((rule.triggerThreshold ?? 0.5) * 100)}% (
                                {(rule.triggerThreshold ?? 0.5).toFixed(2)})
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : project.controls.copilotOverrides.length === 0 ? (
                emptyState([
                  tr("Clique num botão do controle ao lado.", "Click a button on the controller."),
                  tr("Escolha um comando de subsistema abaixo do controle para vinculá-lo.", "Pick a subsystem command below the controller to bind it."),
                ])
              ) : (
                <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1">
                  {project.controls.copilotOverrides.map((ov) => {
                    const sub = motorSubsystems.find((s) => s.id === ov.subsystemId);
                    const subClass = sub ? toPascalCase(sub.name) : "Subsystem";
                    const hasInv = Boolean(
                      project.controls.subsystemInvert?.button &&
                        ov.invertedRequest &&
                        ov.invertedRequest !== ov.request,
                    );
                    const cmdSig = hasInv
                      ? `${subClass}Commands.${requestToCommandMethod(ov.request)}(...) ⇄ ${subClass}Commands.${requestToCommandMethod(ov.invertedRequest!)}(...)`
                      : `${subClass}Commands.${requestToCommandMethod(ov.request)}(...)`;
                    const hasSuggestedOpposite = sub
                      ? Boolean(findOppositeSubsystemRequest(sub, ov.request))
                      : false;
                    const missingInvertPair = Boolean(
                      project.controls.subsystemInvert?.button &&
                        (!ov.invertedRequest || ov.invertedRequest === ov.request),
                    );
                    return (
                      <div
                        key={ov.id}
                        onClick={() => setSelectedButton(ov.button)}
                        onMouseEnter={() => setHoveredButton(ov.button)}
                        onMouseLeave={() => setHoveredButton(null)}
                        className={`space-y-1.5 rounded-lg border px-3 py-2.5 transition-all cursor-pointer ${
                          selectedButton === ov.button
                            ? "border-accent-bright bg-elevated"
                            : missingInvertPair
                              ? "border-amber-500/70 bg-amber-950/15 hover:border-amber-400"
                              : hoveredButton === ov.button
                                ? "border-accent-border bg-[#152036]"
                                : "border-hairline bg-panel hover:border-accent-border"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Select
                            className="w-24 h-8 font-mono text-xs"
                            value={ov.button}
                            onChange={(e) => {
                              const nextBtn = e.target.value as XboxButton;
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  copilotOverrides: prev.controls.copilotOverrides.map((item) =>
                                    item.id === ov.id
                                      ? {
                                          ...item,
                                          button: nextBtn,
                                          triggerThreshold: isAnalogTrigger(nextBtn)
                                            ? item.triggerThreshold
                                            : undefined,
                                        }
                                      : item,
                                  ),
                                },
                              }));
                            }}
                          >
                            {XBOX_BUTTONS.map((btn) => (
                              <option key={btn.value} value={btn.value}>
                                {btn.label}
                              </option>
                            ))}
                          </Select>
                          <Select
                            className="flex-1 h-8 text-xs"
                            value={ov.subsystemId}
                            onChange={(e) => {
                              const nextSubId = e.target.value;
                              const nextSub = motorSubsystems.find((s) => s.id === nextSubId);
                              const nextReq = nextSub?.fsm.requests[0] ?? "STOP";
                              const nextInv = nextSub
                                ? findOppositeSubsystemRequest(nextSub, nextReq)
                                : undefined;
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  copilotOverrides: prev.controls.copilotOverrides.map((item) =>
                                    item.id === ov.id
                                      ? {
                                          ...item,
                                          subsystemId: nextSubId,
                                          request: nextReq,
                                          invertedRequest: nextInv,
                                        }
                                      : item,
                                  ),
                                },
                              }));
                            }}
                          >
                            {motorSubsystems.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </Select>
                          <Select
                            className="flex-1 font-mono h-8 text-xs"
                            value={ov.request}
                            onChange={(e) => {
                              const nextReq = e.target.value;
                              const autoInv =
                                sub && project.controls.subsystemInvert?.button
                                  ? findOppositeSubsystemRequest(sub, nextReq)
                                  : ov.invertedRequest;
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  copilotOverrides: prev.controls.copilotOverrides.map((item) =>
                                    item.id === ov.id
                                      ? {
                                          ...item,
                                          request: nextReq,
                                          invertedRequest:
                                            autoInv === nextReq ? undefined : autoInv,
                                        }
                                      : item,
                                  ),
                                },
                              }));
                            }}
                          >
                            {(sub?.fsm.requests ?? []).map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </Select>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  copilotOverrides: prev.controls.copilotOverrides.filter(
                                    (item) => item.id !== ov.id,
                                  ),
                                },
                              }));
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                          </Button>
                        </div>
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex flex-wrap items-center gap-2 border-t border-hairline/70 pt-2"
                        >
                          <div className="flex-1 min-w-[160px]">
                            <Field
                              path={`controls.copilotOverrides.${ov.id}.invertedRequest`}
                              label={tr("Ao segurar Inverter:", "While holding Invert:")}
                            >
                              <Select
                                className="h-7 font-mono text-[11px]"
                                value={ov.invertedRequest ?? ""}
                                onChange={(e) =>
                                  updateProject((prev) => ({
                                    ...prev,
                                    controls: {
                                      ...prev.controls,
                                      copilotOverrides: prev.controls.copilotOverrides.map((item) =>
                                        item.id === ov.id
                                          ? {
                                              ...item,
                                              invertedRequest: e.target.value || undefined,
                                            }
                                          : item,
                                      ),
                                    },
                                  }))
                                }
                              >
                                <option value="">{tr("(Não inverter)", "(Don't invert)")}</option>
                                {(sub?.fsm.requests ?? [])
                                  .filter((r) => r !== ov.request)
                                  .map((r) => (
                                    <option key={r} value={r}>
                                      ⇄ {r}
                                    </option>
                                  ))}
                              </Select>
                            </Field>
                          </div>
                          {sub && (!hasSuggestedOpposite || !ov.invertedRequest) && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[10px] mt-4 shrink-0"
                              onClick={() =>
                                updateProject((prev) => {
                                  const idx = prev.subsystems.findIndex((s) => s.id === sub.id);
                                  const target = idx >= 0 ? prev.subsystems[idx] : undefined;
                                  if (!target || !isMotorSubsystem(target)) return prev;
                                  const res = ensureReverseRequestOnSubsystem(target, ov.request);
                                  return {
                                    ...prev,
                                    subsystems: prev.subsystems.map((s, i) =>
                                      i === idx ? res.subsystem : s,
                                    ),
                                    controls: {
                                      ...prev.controls,
                                      copilotOverrides: prev.controls.copilotOverrides.map((item) =>
                                        item.id === ov.id
                                          ? { ...item, invertedRequest: res.reverseRequest }
                                          : item,
                                      ),
                                    },
                                  };
                                })
                              }
                            >
                              {tr("+ Criar REVERSE", "+ Create REVERSE")}
                            </Button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-mono text-[11px] text-slate-400">{cmdSig}</p>
                          {missingInvertPair && (
                            <Badge
                              variant="outline"
                              className="text-[10px] border-amber-500/60 bg-amber-950/40 text-amber-300"
                            >
                              {tr("Sem par de inversão", "No inversion pair")}
                            </Badge>
                          )}
                        </div>
                        {isAnalogTrigger(ov.button) && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-2 border-t border-hairline/70 pt-2 text-[11px] text-slate-300"
                          >
                            <span className="font-mono text-[10px] uppercase text-slate-400 shrink-0">
                              {tr("Gatilho ≥", "Trigger ≥")}
                            </span>
                            <input
                              type="range"
                              min={5}
                              max={100}
                              step={5}
                              value={Math.round((ov.triggerThreshold ?? 0.5) * 100)}
                              onChange={(e) => {
                                const thr = Math.round(Number.parseInt(e.target.value, 10)) / 100;
                                updateProject((prev) => ({
                                  ...prev,
                                  controls: {
                                    ...prev.controls,
                                    copilotOverrides: prev.controls.copilotOverrides.map((item) =>
                                      item.id === ov.id ? { ...item, triggerThreshold: thr } : item,
                                    ),
                                  },
                                }));
                              }}
                              className="flex-1"
                            />
                            <span className="w-20 text-right font-mono text-[11px] text-accent-fg shrink-0">
                              {Math.round((ov.triggerThreshold ?? 0.5) * 100)}% (
                              {(ov.triggerThreshold ?? 0.5).toFixed(2)})
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {motorSubsystems.length > 0 && (() => {
            const subInvert = project.controls.subsystemInvert;
            const invertCtrl = subInvert?.controller ?? "copilot";
            const invertBtn = subInvert?.button;
            const applyInvertButton = (
              nextCtrl: "pilot" | "copilot",
              nextBtn?: XboxButton,
            ) => {
              updateProject((prev) => {
                const updated = {
                  ...prev,
                  controls: {
                    ...prev.controls,
                    subsystemInvert: nextBtn
                      ? {
                          controller: nextCtrl,
                          button: nextBtn,
                          triggerThreshold: isAnalogTrigger(nextBtn)
                            ? (prev.controls.subsystemInvert?.triggerThreshold ?? 0.5)
                            : undefined,
                        }
                      : undefined,
                  },
                };
                return nextBtn ? autoPopulateCopilotInversions(updated) : updated;
              });
            };
            return (
              <Card className="order-3">
                <CardHeader className={`flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-hairline py-3 ${openSec.invert ? "border-b" : ""}`}>
                  {secToggle("invert", <ArrowLeftRight className="h-4 w-4 text-amber-400" />, tr("Botão de Inverter Subsistemas (Shift)", "Subsystem Invert Button (Shift)"))}
                  <Badge variant="outline">
                    {invertBtn ? (XBOX_BUTTONS.find((b) => b.value === invertBtn)?.label ?? invertBtn) : tr("Desativado", "Disabled")}
                  </Badge>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => applyInvertButton(port, selectedButton)}
                  >
                    {tr("Usar", "Use")}{" "}{selectedBtnMeta?.label ?? selectedButton} ({port === "pilot" ? tr("Piloto", "Driver") : tr("Copiloto", "Co-driver")})
                  </Button>
                </CardHeader>
                {openSec.invert && (
                <CardContent className="space-y-3 pt-4 text-xs">
                  <p className="text-[11px] text-slate-400">
                    {tr("Enquanto segurar este botão, os botões do Copiloto executam a ação oposta (ex.:", "While this button is held, the co-driver buttons run the opposite action (e.g.")}{" "}
                    <span className="font-mono text-slate-200">INTAKE ⇄ EJECT</span>,{" "}
                    <span className="font-mono text-slate-200">SHOOT ⇄ REVERSE</span>).
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field path="controls.subsystemInvert.controller" label={tr("Controle", "Controller")}>
                      <Select
                        className="h-8 text-xs"
                        value={invertCtrl}
                        onChange={(e) => {
                          const nextCtrl = e.target.value as "pilot" | "copilot";
                          updateProject((prev) => ({
                            ...prev,
                            controls: {
                              ...prev.controls,
                              subsystemInvert: {
                                controller: nextCtrl,
                                button: prev.controls.subsystemInvert?.button,
                                triggerThreshold: prev.controls.subsystemInvert?.triggerThreshold,
                              },
                            },
                          }));
                        }}
                      >
                        <option value="copilot">{tr("Copiloto (Port 1)", "Co-driver (Port 1)")}</option>
                        <option value="pilot">{tr("Piloto (Port 0)", "Driver (Port 0)")}</option>
                      </Select>
                    </Field>
                    <Field path="controls.subsystemInvert.button" label={tr("Botão de Inverter", "Invert Button")}>
                      <Select
                        className="h-8 text-xs font-mono"
                        value={invertBtn ?? ""}
                        onChange={(e) =>
                          applyInvertButton(
                            invertCtrl,
                            (e.target.value || undefined) as XboxButton | undefined,
                          )
                        }
                      >
                        <option value="">{tr("(Desativado)", "(Disabled)")}</option>
                        {XBOX_BUTTONS.map((btn) => (
                          <option key={btn.value} value={btn.value}>
                            {btn.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  {invertBtn && isAnalogTrigger(invertBtn) && (
                    <Field path="controls.subsystemInvert.triggerThreshold" label={tr("Gatilho ≥", "Trigger ≥")}>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={5}
                          max={100}
                          step={5}
                          value={Math.round((subInvert?.triggerThreshold ?? 0.5) * 100)}
                          onChange={(e) => {
                            const thr = Math.round(Number.parseInt(e.target.value, 10)) / 100;
                            updateProject((prev) => ({
                              ...prev,
                              controls: {
                                ...prev.controls,
                                subsystemInvert: prev.controls.subsystemInvert
                                  ? { ...prev.controls.subsystemInvert, triggerThreshold: thr }
                                  : undefined,
                              },
                            }));
                          }}
                          className="flex-1"
                        />
                        <span className="w-16 text-right font-mono text-[11px] text-accent-fg">
                          {Math.round((subInvert?.triggerThreshold ?? 0.5) * 100)}%
                        </span>
                      </div>
                    </Field>
                  )}
                </CardContent>
                )}
              </Card>
            );
          })()}

          {project.drivetrain?.enabled && (() => {
            const dt = project.drivetrain;
            const list = dt.teleopPathfinding ?? [];
            const fieldL = project.project.fieldLengthMeters;
            const fieldW = project.project.fieldWidthMeters;
            const lm = getRebuilt2026Landmarks(fieldL, fieldW);
            const autoPaths = project.autonomous?.paths ?? [];

            const patchTeleopPathfinding = (
              updater: (prevList: TeleopPathfindTarget[]) => TeleopPathfindTarget[],
            ) => {
              updateProject((prev) =>
                prev.drivetrain
                  ? {
                      ...prev,
                      drivetrain: {
                        ...prev.drivetrain,
                        teleopPathfinding: updater(prev.drivetrain.teleopPathfinding ?? []),
                      },
                    }
                  : prev,
              );
            };

            const addAdStarTarget = (preset: {
              name: string;
              x: number;
              y: number;
              rotationDeg: number;
            }) => {
              const nextItem: TeleopPathfindTarget = {
                id: `adstar-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                name: preset.name,
                controller: port,
                button: selectedButton,
                triggerThreshold: isAnalogTrigger(selectedButton) ? 0.5 : undefined,
                triggerMode: "whileTrue",
                mode: "pose",
                x: round2(preset.x),
                y: round2(preset.y),
                rotationDeg: preset.rotationDeg,
                allianceFlip: true,
                goalEndVelocityMps: 0,
              };
              patchTeleopPathfinding((prev) => [...prev, nextItem]);
            };

            const quickPresets = [
              {
                label: "+ Outpost",
                name: "Ir Outpost",
                x: lm.blueOutpost.x2 + 0.55,
                y: (lm.blueOutpost.y1 + lm.blueOutpost.y2) / 2,
                rotationDeg: 180,
              },
              {
                label: "+ Depot",
                name: "Ir Depot",
                x: lm.blueDepot.x2 + 0.65,
                y: (lm.blueDepot.y1 + lm.blueDepot.y2) / 2,
                rotationDeg: 180,
              },
              {
                label: tr("+ Disparo Hub", "+ Hub Shot"),
                name: "Alinhar Hub",
                x: lm.blueHub.x1 - 1.25,
                y: (lm.blueHub.y1 + lm.blueHub.y2) / 2,
                rotationDeg: 0,
              },
              {
                label: tr("+ Torre", "+ Tower"),
                name: "Ir Torre",
                x: lm.blueTower.x2 + 0.55,
                y: (lm.blueTower.y1 + lm.blueTower.y2) / 2,
                rotationDeg: 180,
              },
            ];

            return (
              <Card className="order-4">
                <CardHeader className={`flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-hairline py-3 ${openSec.adstar ? "border-b" : ""}`}>
                  {secToggle("adstar", <Navigation className="h-4 w-4 text-cyan-400" />, tr("Rotas AD* em Tempo Real (Ciprix LocalADStarAK)", "Real-Time AD* Routes (Ciprix LocalADStarAK)"))}
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{list.length}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setActiveTab("autonomous")}
                    >
                      <Grid3X3 className="h-3.5 w-3.5 text-sky-400" />
                      {tr("Grade NavGrid", "NavGrid")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        addAdStarTarget({
                          name: tr(`Ponto ${list.length + 1}`, `Point ${list.length + 1}`),
                          x: round2(lm.blueAllianceLineX - 0.8),
                          y: round2(fieldW * 0.5),
                          rotationDeg: 0,
                        })
                      }
                    >
                      <Plus className="h-3.5 w-3.5 text-cyan-400" />
                      {tr("Nova Rota", "New Route")}
                    </Button>
                  </div>
                </CardHeader>

                {openSec.adstar && (
                <CardContent className="space-y-3 pt-4 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400 mr-1">
                      {tr("Mapear em", "Map to")}{" "}<strong className="font-mono text-white">{selectedBtnMeta?.label ?? selectedButton}</strong> ({port === "pilot" ? tr("Piloto", "Driver") : tr("Copiloto", "Co-driver")}):
                    </span>
                    {quickPresets.map((qp) => (
                      <Button
                        key={qp.name}
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => addAdStarTarget(qp)}
                      >
                        {qp.label}
                      </Button>
                    ))}
                  </div>

                  {list.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-line-strong bg-panel p-4 text-center text-xs text-slate-400">
                      {tr("Clique em um botão no Xbox e escolha um destino acima para dirigir até lá com o AD* desviando dos obstáculos (", "Click an Xbox button and pick a destination above to drive there with AD* avoiding obstacles (")}<span className="font-mono">navgrid.json</span>).
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {list.map((tp) => (
                        <div
                          key={tp.id}
                          onClick={() => {
                            if (tp.controller === port) setSelectedButton(tp.button);
                          }}
                          className="rounded-lg border border-hairline bg-panel p-3 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Input
                              className="h-7 flex-1 min-w-[110px] text-xs font-mono"
                              value={tp.name}
                              onChange={(e) =>
                                patchTeleopPathfinding((prev) =>
                                  prev.map((x) =>
                                    x.id === tp.id ? { ...x, name: e.target.value } : x,
                                  ),
                                )
                              }
                            />
                            <Select
                              className="h-7 w-24 text-[11px]"
                              value={tp.controller}
                              onChange={(e) =>
                                patchTeleopPathfinding((prev) =>
                                  prev.map((x) =>
                                    x.id === tp.id
                                      ? { ...x, controller: e.target.value as "pilot" | "copilot" }
                                      : x,
                                  ),
                                )
                              }
                            >
                              <option value="pilot">{tr("Piloto", "Driver")}</option>
                              <option value="copilot">{tr("Copiloto", "Co-driver")}</option>
                            </Select>
                            <Select
                              className="h-7 w-20 font-mono text-[11px]"
                              value={tp.button}
                              onChange={(e) => {
                                const btn = e.target.value as XboxButton;
                                patchTeleopPathfinding((prev) =>
                                  prev.map((x) =>
                                    x.id === tp.id
                                      ? {
                                          ...x,
                                          button: btn,
                                          triggerThreshold: isAnalogTrigger(btn)
                                            ? (x.triggerThreshold ?? 0.5)
                                            : undefined,
                                        }
                                      : x,
                                  ),
                                );
                              }}
                            >
                              {XBOX_BUTTONS.map((b) => (
                                <option key={b.value} value={b.value}>
                                  {b.label}
                                </option>
                              ))}
                            </Select>
                            <Select
                              className="h-7 w-28 text-[11px]"
                              value={tp.triggerMode}
                              onChange={(e) =>
                                patchTeleopPathfinding((prev) =>
                                  prev.map((x) =>
                                    x.id === tp.id
                                      ? { ...x, triggerMode: e.target.value as "whileTrue" | "onTrue" }
                                      : x,
                                  ),
                                )
                              }
                            >
                              <option value="whileTrue">{tr("Segurar (whileTrue)", "Hold (whileTrue)")}</option>
                              <option value="onTrue">{tr("1 toque (onTrue)", "1 press (onTrue)")}</option>
                            </Select>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={(e) => {
                                e.stopPropagation();
                                patchTeleopPathfinding((prev) => prev.filter((x) => x.id !== tp.id));
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                            </Button>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-center">
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-[10px] text-slate-400">{tr("Modo", "Mode")}</span>
                              <Select
                                className="h-7 flex-1 text-[11px] font-mono"
                                value={tp.mode}
                                onChange={(e) =>
                                  patchTeleopPathfinding((prev) =>
                                    prev.map((x) =>
                                      x.id === tp.id
                                        ? {
                                            ...x,
                                            mode: e.target.value as "pose" | "path",
                                            pathName: x.pathName ?? autoPaths[0]?.name ?? "",
                                          }
                                        : x,
                                    ),
                                  )
                                }
                              >
                                <option value="pose">Pose 2D</option>
                                <option value="path">{tr("Ir até .path", "Go to .path")}</option>
                              </Select>
                            </div>

                            {tp.mode === "pose" ? (
                              <>
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">X</span>
                                  <Input
                                    type="number"
                                    step="0.05"
                                    className="h-7 px-1.5 text-[11px] font-mono"
                                    value={tp.x}
                                    onChange={(e) =>
                                      patchTeleopPathfinding((prev) =>
                                        prev.map((x) =>
                                          x.id === tp.id
                                            ? { ...x, x: Number.parseFloat(e.target.value) || 0 }
                                            : x,
                                        ),
                                      )
                                    }
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">Y</span>
                                  <Input
                                    type="number"
                                    step="0.05"
                                    className="h-7 px-1.5 text-[11px] font-mono"
                                    value={tp.y}
                                    onChange={(e) =>
                                      patchTeleopPathfinding((prev) =>
                                        prev.map((x) =>
                                          x.id === tp.id
                                            ? { ...x, y: Number.parseFloat(e.target.value) || 0 }
                                            : x,
                                        ),
                                      )
                                    }
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="font-mono text-[10px] text-slate-400">R°</span>
                                  <Input
                                    type="number"
                                    step="5"
                                    className="h-7 px-1.5 text-[11px] font-mono"
                                    value={tp.rotationDeg}
                                    onChange={(e) =>
                                      patchTeleopPathfinding((prev) =>
                                        prev.map((x) =>
                                          x.id === tp.id
                                            ? {
                                                ...x,
                                                rotationDeg: Number.parseFloat(e.target.value) || 0,
                                              }
                                            : x,
                                        ),
                                      )
                                    }
                                  />
                                </div>
                              </>
                            ) : (
                              <div className="col-span-3 flex items-center gap-1.5">
                                <span className="font-mono text-[10px] text-slate-400">.path</span>
                                {autoPaths.length > 0 ? (
                                  <Select
                                    className="h-7 flex-1 text-[11px] font-mono"
                                    value={tp.pathName ?? ""}
                                    onChange={(e) =>
                                      patchTeleopPathfinding((prev) =>
                                        prev.map((x) =>
                                          x.id === tp.id ? { ...x, pathName: e.target.value } : x,
                                        ),
                                      )
                                    }
                                  >
                                    {!autoPaths.some((p) => p.name === tp.pathName) && (
                                      <option value={tp.pathName ?? ""}>
                                        {tp.pathName || tr("(Selecione .path)", "(Select .path)")}
                                      </option>
                                    )}
                                    {autoPaths.map((p) => (
                                      <option key={p.id} value={p.name}>
                                        {p.name}.path
                                      </option>
                                    ))}
                                  </Select>
                                ) : (
                                  <Input
                                    className="h-7 flex-1 text-[11px] font-mono"
                                    placeholder="NomeDoPath"
                                    value={tp.pathName ?? ""}
                                    onChange={(e) =>
                                      patchTeleopPathfinding((prev) =>
                                        prev.map((x) =>
                                          x.id === tp.id ? { ...x, pathName: e.target.value } : x,
                                        ),
                                      )
                                    }
                                  />
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 border-t border-hairline/70 pt-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] text-slate-400">{tr("Vel Máx", "Max Vel")}</span>
                              <Input
                                type="number"
                                step="0.2"
                                min={0.5}
                                max={10}
                                className="h-6 w-16 px-1.5 text-[11px] font-mono"
                                value={tp.maxVelocityMps ?? Math.min(dt.maxSpeedMps, 3.8)}
                                onChange={(e) =>
                                  patchTeleopPathfinding((prev) =>
                                    prev.map((x) =>
                                      x.id === tp.id
                                        ? {
                                            ...x,
                                            maxVelocityMps: Math.max(
                                              0.5,
                                              Number.parseFloat(e.target.value) || 3.0,
                                            ),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                              />
                              {tp.mode === "pose" && (
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={tp.allianceFlip}
                                    onChange={(e) =>
                                      patchTeleopPathfinding((prev) =>
                                        prev.map((x) =>
                                          x.id === tp.id
                                            ? { ...x, allianceFlip: e.target.checked }
                                            : x,
                                        ),
                                      )
                                    }
                                  />
                                  {tr("Flip aliança", "Alliance flip")}
                                </label>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[10px] text-emerald-300">{tr("Ao chegar:", "On arrival:")}</span>
                              <Select
                                className="h-6 w-32 text-[10px] font-mono"
                                value={tp.onArrivalRequest ?? ""}
                                onChange={(e) =>
                                  patchTeleopPathfinding((prev) =>
                                    prev.map((x) =>
                                      x.id === tp.id
                                        ? { ...x, onArrivalRequest: e.target.value || undefined }
                                        : x,
                                    ),
                                  )
                                }
                              >
                                <option value="">{tr("(Só dirigir)", "(Drive only)")}</option>
                                {project.superstructure.requests.map((req) => (
                                  <option key={req} value={req}>
                                    {req}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
                )}
              </Card>
            );
          })()}

          {showJava && previewFile && (
            <Card className="order-1 h-[380px] flex flex-col overflow-hidden animate-fade-in">
              <CodeViewer
                filePath={previewFile.path}
                content={previewFile.content}
                className="flex-1"
              />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
