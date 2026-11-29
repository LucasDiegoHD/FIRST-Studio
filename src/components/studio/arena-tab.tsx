"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  Code2,
  Eye,
  Gauge,
  Hexagon,
  ImagePlus,
  Layers,
  Magnet,
  MousePointer,
  Navigation,
  Play,
  Plus,
  RotateCcw,
  Route,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wind,
  X,
  Zap,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useProject } from "@/context/project-context";
import {
  clamp,
  evaluateRobotInZones,
  getActiveZoneShape,
  getRebuilt2026Landmarks,
  mirrorShape,
  REBUILT_ZONE_PRESETS,
  round2,
  shapeCenter,
  translateShape,
  type FieldRect,
  type RobotPose2d,
} from "@/lib/arena/rebuilt-2026";
import { simulateAutoRoutine } from "@/lib/autonomous/pathplanner-engine";
import { toUpperSnake } from "@/lib/generator/java-utils";
import { isEditableTarget } from "@/lib/keyboard-shortcuts";
import {
  isLedSubsystem,
  isMotorSubsystem,
  type FieldZone,
  type LedPattern,
  type PilotPriorityBinding,
  type RobotBorderSide,
  type RumblePattern,
  type SuperTransition,
  type XboxButton,
  type ZoneEffect,
  type ZoneMirror,
  type ZonePoint,
  type ZoneShape,
  type ZoneType,
} from "@/lib/schema/ciprix-project";
import {
  applyTutorialZoneExample,
  buildTutorialZonePreview,
  TUTORIAL_EXAMPLE_ZONE_ID,
} from "@/lib/tutorial/steps";
import { CodeViewer } from "./code-viewer";

type ArenaMode = "edit" | "simulate";
type ArenaInnerTab = "zones" | "presets";
type ToolMode = "select" | "rectangle" | "circle" | "polygon";

const POLY_CLOSE_SNAP_RADIUS = 0.55;

type DragAction =
  | { kind: "drawRect"; start: ZonePoint; current: ZonePoint }
  | { kind: "drawCircle"; center: ZonePoint; radius: number }
  | { kind: "moveZone"; zoneId: string; last: ZonePoint }
  | { kind: "rectCorner"; zoneId: string; corner: "p1" | "p2" }
  | { kind: "circleRadius"; zoneId: string }
  | { kind: "polyVertex"; zoneId: string; index: number }
  | { kind: "dragRobot" };

const ZONE_META: Record<
  ZoneType,
  {
    color: string;
    label: { pt: string; en: string };
    hint: { pt: string; en: string };
    icon: React.ReactNode;
  }
> = {
  trigger: {
    color: "#38bdf8",
    label: { pt: "Gatilho", en: "Trigger" },
    hint: {
      pt: "Dispara comandos automáticos ao entrar ou ficar dentro da área.",
      en: "Triggers automated commands when inside or entering.",
    },
    icon: <Zap className="h-3.5 w-3.5 text-sky-400" />,
  },
  suction: {
    color: "#34d399",
    label: { pt: "Sucção", en: "Suction" },
    hint: {
      pt: "Puxa o robô suavemente para o centro/eixo da zona (ex.: Trench).",
      en: "Gently pulls the robot toward the zone center (e.g. Trench).",
    },
    icon: <Magnet className="h-3.5 w-3.5 text-emerald-400" />,
  },
  magnet: {
    color: "#c084fc",
    label: { pt: "Ímã de Borda", en: "Border Magnet" },
    hint: {
      pt: "Atrai a borda/bumper do robô até encostar na área da arena.",
      en: "Pulls the selected robot bumper border flush against this arena zone.",
    },
    icon: <Magnet className="h-3.5 w-3.5 text-purple-400" />,
  },
  repulsion: {
    color: "#fb923c",
    label: { pt: "Repulsão", en: "Repulsion" },
    hint: {
      pt: "Empurra o robô para longe de obstáculos como o Hub ou postes.",
      en: "Pushes the robot away from obstacles like the Hub.",
    },
    icon: <Wind className="h-3.5 w-3.5 text-orange-400" />,
  },
  speedLimit: {
    color: "#facc15",
    label: { pt: "Freio / Limite", en: "Speed Limit" },
    hint: {
      pt: "Reduz a velocidade máxima dentro da zona (ex.: subir o Bump).",
      en: "Caps max translation speed inside the zone (e.g. Bump).",
    },
    icon: <Layers className="h-3.5 w-3.5 text-yellow-400" />,
  },
  forbidden: {
    color: "#f43f5e",
    label: { pt: "Proibida", en: "Forbidden" },
    hint: {
      pt: "Repulsão forte + aviso de alerta persistente no Driver Station.",
      en: "Strong repulsion + persistent Driver Station alert.",
    },
    icon: <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />,
  },
};

const MAGNET_SIDE_OPTIONS: { value: RobotBorderSide; pt: string; en: string }[] = [
  { value: "any", pt: "Qualquer borda", en: "Any border" },
  { value: "front", pt: "Frente (+X)", en: "Front (+X)" },
  { value: "back", pt: "Costas (-X)", en: "Back (-X)" },
  { value: "left", pt: "Esquerda (+Y)", en: "Left (+Y)" },
  { value: "right", pt: "Direita (-Y)", en: "Right (-Y)" },
];

const MAGNET_BUTTON_OPTIONS: { value: XboxButton; label: string }[] = [
  { value: "leftBumper", label: "LB" },
  { value: "rightBumper", label: "RB" },
  { value: "leftTrigger", label: "LT" },
  { value: "rightTrigger", label: "RT" },
  { value: "a", label: "A" },
  { value: "b", label: "B" },
  { value: "x", label: "X" },
  { value: "y", label: "Y" },
];

function formatShapeLabel(kind: ZoneShape["kind"], locale: "pt" | "en"): string {
  if (kind === "rectangle") return locale === "pt" ? "Retângulo" : "Rect";
  if (kind === "circle") return locale === "pt" ? "Círculo" : "Circle";
  return locale === "pt" ? "Polígono" : "Polygon";
}

function formatMirrorLabel(mirror: ZoneMirror, locale: "pt" | "en"): string {
  if (locale === "pt") {
    if (mirror === "both") return "Espelho 180°";
    if (mirror === "x") return "Espelho X";
    if (mirror === "y") return "Espelho Y";
    return "Só Azul";
  }
  return mirror === "none" ? "Blue only" : `Mirror ${mirror}`;
}

export function ArenaTab({ tutorialPreview = false }: { tutorialPreview?: boolean }) {
  const { project, generatedFiles, updateProject, setActiveTab, locale, tr } = useProject();
  const fieldL = project.project.fieldLengthMeters;
  const fieldW = project.project.fieldWidthMeters;
  const userZones = useMemo(() => project.zones ?? [], [project.zones]);
  const isTutorialDemo = Boolean(tutorialPreview && userZones.length === 0);
  const zones = useMemo(
    () => (isTutorialDemo ? buildTutorialZonePreview(project) : userZones),
    [isTutorialDemo, project, userZones],
  );

  const [mode, setMode] = useState<ArenaMode>("edit");
  const [innerTab, setInnerTab] = useState<ArenaInnerTab>(
    zones.length > 0 ? "zones" : "presets",
  );
  const [showCoords, setShowCoords] = useState(false);
  const [tool, setTool] = useState<ToolMode>("select");
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [showMirror, setShowMirror] = useState(true);
  const [showRebuilt, setShowRebuilt] = useState(true);
  const [showJava, setShowJava] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(
    zones[0]?.id ?? null,
  );
  const [polyDraft, setPolyDraft] = useState<ZonePoint[]>([]);
  const [cursorField, setCursorField] = useState<ZonePoint | null>(null);
  const [drag, setDrag] = useState<DragAction | null>(null);
  const [bgImageUrl, setBgImageUrl] = useState<string | null>(null);
  const [bgOpacity, setBgOpacity] = useState(0.5);

  // Simulation state (REBUILT 2026)
  const [simAlliance, setSimAlliance] = useState<"Blue" | "Red">(
    project.project.defaultAlliance,
  );
  const [robotPose, setRobotPose] = useState<RobotPose2d>(() => ({
    x: round2(Math.min(2.2, fieldL * 0.15)),
    y: round2(fieldW / 2),
    thetaRad: 0,
  }));
  const [driveTarget, setDriveTarget] = useState<ZonePoint | null>(null);
  const [autoPatrol, setAutoPatrol] = useState(false);
  const [arenaAutoPlay, setArenaAutoPlay] = useState(false);
  const [arenaAutoId, setArenaAutoId] = useState<string>(
    project.autonomous?.routines[0]?.id ?? "",
  );
  const [simSpeedMps, setSimSpeedMps] = useState(0);
  const [trail, setTrail] = useState<{ x: number; y: number; color: string }[]>([]);
  const [simLogs, setSimLogs] = useState<
    { id: string; text: string; tone: "info" | "warn" | "alert" }[]
  >([]);
  const [zoneFlashes, setZoneFlashes] = useState<Record<string, { label: string; until: number }>>({});
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const robotPoseRef = useRef<RobotPose2d>(robotPose);
  const patrolIdxRef = useRef(0);
  const patrolTimerRef = useRef(0);
  const arenaAutoTimeRef = useRef(0);
  const lastTrailRef = useRef<ZonePoint | null>(null);
  const prevZoneIdsRef = useRef<Set<string>>(new Set());

  const autoRoutines = useMemo(() => project.autonomous?.routines ?? [], [project.autonomous?.routines]);
  const selectedArenaRoutine = useMemo(
    () => autoRoutines.find((r) => r.id === arenaAutoId) ?? autoRoutines[0] ?? null,
    [autoRoutines, arenaAutoId],
  );
  const arenaAutoSim = useMemo(
    () =>
      simulateAutoRoutine(
        selectedArenaRoutine,
        project.autonomous?.paths ?? [],
        project,
        fieldL,
        fieldW,
      ),
    [selectedArenaRoutine, project, fieldL, fieldW],
  );

  const svgRef = useRef<SVGSVGElement | null>(null);
  const bgInputRef = useRef<HTMLInputElement | null>(null);

  const activeZoneId = zones.some((z) => z.id === selectedZoneId)
    ? selectedZoneId
    : (zones[0]?.id ?? null);
  const selectedZone = zones.find((z) => z.id === activeZoneId) ?? null;

  const landmarks = useMemo(
    () => getRebuilt2026Landmarks(fieldL, fieldW),
    [fieldL, fieldW],
  );

  const bumperHalfL = (project.drivetrain?.wheelBaseMeters ?? 0.56) / 2 + 0.08;
  const bumperHalfW = (project.drivetrain?.trackWidthMeters ?? 0.56) / 2 + 0.08;

  const simEval = useMemo(
    () =>
      evaluateRobotInZones(
        zones,
        robotPose,
        simAlliance,
        fieldL,
        fieldW,
        robotPose.thetaRad,
        bumperHalfL,
        bumperHalfW,
      ),
    [zones, robotPose, simAlliance, fieldL, fieldW, bumperHalfL, bumperHalfW],
  );

  useEffect(() => {
    robotPoseRef.current = robotPose;
  }, [robotPose]);

  useEffect(() => {
    return () => {
      if (bgImageUrl) URL.revokeObjectURL(bgImageUrl);
    };
  }, [bgImageUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPolyDraft([]);
        setDrag(null);
        setDriveTarget(null);
        setAutoPatrol(false);
        setArenaAutoPlay(false);
        return;
      }
      if (mode === "simulate" && !isEditableTarget(e.target)) {
        const k = e.key.toLowerCase();
        if (
          ["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(
            k,
          )
        ) {
          e.preventDefault();
          pressedKeysRef.current.add(k);
          if (k !== "q" && k !== "e") {
            setDriveTarget(null);
            setAutoPatrol(false);
            setArenaAutoPlay(false);
          }
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      pressedKeysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [mode]);

  const describeZoneActions = useCallback(
    (z: FieldZone, edge: "enteredZone" | "leftZone"): string[] => {
      const labels: string[] = [];
      for (const p of project.controls.pilotPriority) {
        if (p.source !== "zone" || p.zoneId !== z.id) continue;
        if (edge === "enteredZone" && p.zoneTrigger !== "leftZone") {
          labels.push(`Request: ${p.request}`);
        } else if (edge === "leftZone" && p.zoneTrigger === "leftZone") {
          labels.push(`Request: ${p.request}`);
        }
      }
      for (const tr of project.superstructure.transitions ?? []) {
        if (tr.zoneId !== z.id) continue;
        if (edge === "enteredZone" && tr.condition === "inZone") {
          labels.push(`${tr.fromState} → ${tr.toState}`);
        } else if (edge === "leftZone" && tr.condition === "outOfZone") {
          labels.push(`${tr.fromState} → ${tr.toState}`);
        }
      }
      for (const eff of z.effects ?? []) {
        const matchEdge =
          edge === "enteredZone" ? eff.when !== "leftZone" : eff.when === "leftZone";
        if (!matchEdge) continue;
        if (eff.kind === "subsystemRequest") {
          const subName =
            project.subsystems.find((s) => s.id === eff.subsystemId)?.name ?? tr("Subsistema", "Subsystem");
          labels.push(`${subName}.${eff.request}`);
        } else if (eff.kind === "leds") {
          labels.push(`LED ${eff.pattern}`);
        } else if (eff.kind === "rumble") {
          labels.push(`Vibrar ${eff.controller}`);
        } else if (eff.kind === "log") {
          labels.push(`Log: ${eff.key}`);
        }
      }
      return labels;
    },
    [project.controls.pilotPriority, project.superstructure.transitions, project.subsystems, tr],
  );

  useEffect(() => {
    if (mode !== "simulate") return;
    let rafId = 0;
    let lastTs = performance.now();
    const maxSpeed = project.drivetrain?.maxSpeedMps ?? 4.2;

    const rectCenter = (r: FieldRect): ZonePoint => ({
      x: (r.x1 + r.x2) / 2,
      y: (r.y1 + r.y2) / 2,
    });
    const patrolWaypoints: ZonePoint[] =
      zones.length > 0
        ? zones.map((z) => shapeCenter(getActiveZoneShape(z, simAlliance, fieldL, fieldW)))
        : [
            rectCenter(landmarks.blueBumps[0]),
            rectCenter(landmarks.blueTrenches[0]),
            rectCenter(landmarks.neutralFuelZone),
            { x: round2(fieldL * 0.25), y: round2(fieldW / 2) },
          ];

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const keys = pressedKeysRef.current;

      if (arenaAutoPlay && arenaAutoSim.totalTimeSec > 0.05 && drag?.kind !== "dragRobot") {
        arenaAutoTimeRef.current =
          (arenaAutoTimeRef.current + dt) % Math.max(0.1, arenaAutoSim.totalTimeSec);
        const sampled = arenaAutoSim.sampleAt(arenaAutoTimeRef.current);
        const rawSt = sampled.state;
        const simPose: RobotPose2d =
          simAlliance === "Red"
            ? {
                x: clamp(fieldL - rawSt.x, 0.42, fieldL - 0.42),
                y: clamp(fieldW - rawSt.y, 0.42, fieldW - 0.42),
                thetaRad: rawSt.rotationRad + Math.PI,
              }
            : {
                x: clamp(rawSt.x, 0.42, fieldL - 0.42),
                y: clamp(rawSt.y, 0.42, fieldW - 0.42),
                thetaRad: rawSt.rotationRad,
              };
        robotPoseRef.current = simPose;
        setRobotPose(simPose);
        setSimSpeedMps(rawSt.velMps);
        const ev = evaluateRobotInZones(
          zones,
          simPose,
          simAlliance,
          fieldL,
          fieldW,
          simPose.thetaRad,
          bumperHalfL,
          bumperHalfW,
        );
        const lastPt = lastTrailRef.current;
        if (!lastPt || Math.hypot(simPose.x - lastPt.x, simPose.y - lastPt.y) >= 0.16) {
          const c = ev.currentZone
            ? (ev.currentZone.colorHex ?? ZONE_META[ev.currentZone.type].color)
            : "#38bdf8";
          lastTrailRef.current = { x: simPose.x, y: simPose.y };
          setTrail((prevT) => [...prevT.slice(-54), { x: simPose.x, y: simPose.y, color: c }]);
        }
        const nextIds = new Set(ev.activeZones.map((z) => z.id));
        const prevIds = prevZoneIdsRef.current;
        const events: { id: string; text: string; tone: "info" | "warn" | "alert" }[] = [];
        const newFlashes: Record<string, { label: string; until: number }> = {};
        for (const az of ev.activeZones) {
          if (!prevIds.has(az.id)) {
            const actionLabels = describeZoneActions(az, "enteredZone");
            const actionDesc = actionLabels.length > 0 ? ` · ⚡ ${actionLabels.join(", ")}` : "";
            events.push({
              id: `in-${az.id}-${now}`,
              text: tr(`Entrou em ${az.name}${actionDesc}`, `Entered ${az.name}${actionDesc}`),
              tone: az.type === "forbidden" ? "alert" : "info",
            });
            if (actionLabels.length > 0) {
              newFlashes[az.id] = { label: actionLabels[0], until: now + 950 };
            }
          }
        }
        for (const oldId of prevIds) {
          if (!nextIds.has(oldId)) {
            const zObj = zones.find((z) => z.id === oldId);
            const leftLabels = zObj ? describeZoneActions(zObj, "leftZone") : [];
            events.push({
              id: `out-${oldId}-${now}`,
              text: tr(`Saiu de ${zObj?.name ?? oldId}${leftLabels.length > 0 ? ` · ⚡ ${leftLabels.join(", ")}` : ""}`, `Left ${zObj?.name ?? oldId}${leftLabels.length > 0 ? ` · ⚡ ${leftLabels.join(", ")}` : ""}`),
              tone: "info",
            });
          }
        }
        if (events.length > 0) {
          prevZoneIdsRef.current = nextIds;
          setSimLogs((prevL) => [...events, ...prevL].slice(0, 6));
          if (Object.keys(newFlashes).length > 0) {
            setZoneFlashes((prev) => ({ ...prev, ...newFlashes }));
            const addedIds = Object.keys(newFlashes);
            window.setTimeout(() => {
              setZoneFlashes((prev) => {
                const next = { ...prev };
                for (const id of addedIds) delete next[id];
                return next;
              });
            }, 950);
          }
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      let ix = 0;
      let iy = 0;
      let omega = 0;
      if (keys.has("d") || keys.has("arrowright")) ix += 1;
      if (keys.has("a") || keys.has("arrowleft")) ix -= 1;
      if (keys.has("w") || keys.has("arrowup")) iy += 1;
      if (keys.has("s") || keys.has("arrowdown")) iy -= 1;
      if (keys.has("q")) omega += 2.6;
      if (keys.has("e")) omega -= 2.6;

      const cur = robotPoseRef.current;
      let goalPoint: ZonePoint | null = null;
      if (ix === 0 && iy === 0) {
        if (autoPatrol && patrolWaypoints.length > 0) {
          const idx = patrolIdxRef.current % patrolWaypoints.length;
          goalPoint = patrolWaypoints[idx];
          patrolTimerRef.current += dt;
          if (Math.hypot(goalPoint.x - cur.x, goalPoint.y - cur.y) < 0.35 || patrolTimerRef.current > 2.4) {
            patrolIdxRef.current = (idx + 1) % patrolWaypoints.length;
            patrolTimerRef.current = 0;
            goalPoint = patrolWaypoints[patrolIdxRef.current];
          }
        } else if (driveTarget) {
          const distGoal = Math.hypot(driveTarget.x - cur.x, driveTarget.y - cur.y);
          if (distGoal < 0.14) {
            setDriveTarget(null);
          } else {
            goalPoint = driveTarget;
          }
        }
      }

      let autoSteerAngle: number | null = null;
      if (goalPoint) {
        const dxG = goalPoint.x - cur.x;
        const dyG = goalPoint.y - cur.y;
        const distG = Math.hypot(dxG, dyG);
        if (distG > 0.05) {
          const scale = clamp(distG * 1.4, 0.35, 1.0);
          ix = (dxG / distG) * scale;
          iy = (dyG / distG) * scale;
          autoSteerAngle = Math.atan2(dyG, dxG);
        }
      } else if (ix !== 0 || iy !== 0) {
        const mag = Math.hypot(ix, iy);
        ix /= mag;
        iy /= mag;
      }

      if (drag?.kind !== "dragRobot") {
        const ev = evaluateRobotInZones(
          zones,
          cur,
          simAlliance,
          fieldL,
          fieldW,
          cur.thetaRad,
          bumperHalfL,
          bumperHalfW,
        );
        const vx = (ix + ev.forceVec.x * 1.35) * maxSpeed * ev.speedFactor;
        const vy = (iy + ev.forceVec.y * 1.35) * maxSpeed * ev.speedFactor;
        const speedMag = Math.hypot(vx, vy);

        const nextX = clamp(cur.x + vx * dt, 0.42, fieldL - 0.42);
        const nextY = clamp(cur.y + vy * dt, 0.42, fieldW - 0.42);
        const nextTheta =
          omega !== 0
            ? cur.thetaRad + omega * dt
            : autoSteerAngle !== null
              ? autoSteerAngle
              : cur.thetaRad;

        if (
          Math.abs(nextX - cur.x) > 1e-4 ||
          Math.abs(nextY - cur.y) > 1e-4 ||
          Math.abs(nextTheta - cur.thetaRad) > 1e-4
        ) {
          const nextPose = { x: nextX, y: nextY, thetaRad: nextTheta };
          robotPoseRef.current = nextPose;
          setRobotPose(nextPose);
          setSimSpeedMps(speedMag);

          const lastPt = lastTrailRef.current;
          if (!lastPt || Math.hypot(nextX - lastPt.x, nextY - lastPt.y) >= 0.16) {
            const c = ev.currentZone
              ? (ev.currentZone.colorHex ?? ZONE_META[ev.currentZone.type].color)
              : "#38bdf8";
            lastTrailRef.current = { x: nextX, y: nextY };
            setTrail((prevT) => [...prevT.slice(-54), { x: nextX, y: nextY, color: c }]);
          }
        } else {
          setSimSpeedMps(0);
        }

        const nextIds = new Set(ev.activeZones.map((z) => z.id));
        const prevIds = prevZoneIdsRef.current;
        const events: { id: string; text: string; tone: "info" | "warn" | "alert" }[] = [];
        const newFlashes: Record<string, { label: string; until: number }> = {};
        for (const az of ev.activeZones) {
          if (!prevIds.has(az.id)) {
            const actionLabels = describeZoneActions(az, "enteredZone");
            const effect =
              az.type === "speedLimit"
                ? ` · Freio ${Math.round((az.speedFactor ?? 0.5) * 100)}%`
                : az.type === "suction"
                  ? tr(" · Puxando ao eixo", " · Pulling to axis")
                  : az.type === "magnet"
                    ? tr(` · Ímã (${az.magnetSide ?? "any"})`, ` · Magnet (${az.magnetSide ?? "any"})`)
                    : az.type === "repulsion"
                      ? tr(" · Repulsão ativa", " · Repulsion active")
                      : az.type === "forbidden"
                        ? " · ALERTA PROIBIDA"
                        : actionLabels.length > 0
                          ? ` · ⚡ ${actionLabels.join(", ")}`
                          : tr(" · Gatilho ativo", " · Trigger active");
            events.push({
              id: `in-${az.id}-${now}`,
              text: tr(`Entrou em ${az.name}${effect}`, `Entered ${az.name}${effect}`),
              tone: az.type === "forbidden" ? "alert" : az.type === "speedLimit" || az.type === "repulsion" ? "warn" : "info",
            });
            if (actionLabels.length > 0 || az.type === "trigger") {
              newFlashes[az.id] = {
                label: actionLabels[0] ?? az.name,
                until: now + 950,
              };
            }
          }
        }
        for (const oldId of prevIds) {
          if (!nextIds.has(oldId)) {
            const zObj = zones.find((z) => z.id === oldId);
            const leftLabels = zObj ? describeZoneActions(zObj, "leftZone") : [];
            events.push({
              id: `out-${oldId}-${now}`,
              text: tr(`Saiu de ${zObj?.name ?? oldId}${leftLabels.length > 0 ? ` · ⚡ ${leftLabels.join(", ")}` : ""}`, `Left ${zObj?.name ?? oldId}${leftLabels.length > 0 ? ` · ⚡ ${leftLabels.join(", ")}` : ""}`),
              tone: "info",
            });
          }
        }
        if (events.length > 0) {
          prevZoneIdsRef.current = nextIds;
          setSimLogs((prevL) => [...events, ...prevL].slice(0, 6));
          if (Object.keys(newFlashes).length > 0) {
            setZoneFlashes((prev) => ({ ...prev, ...newFlashes }));
            const addedIds = Object.keys(newFlashes);
            window.setTimeout(() => {
              setZoneFlashes((prev) => {
                const next = { ...prev };
                for (const id of addedIds) delete next[id];
                return next;
              });
            }, 950);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    mode,
    tr,
    zones,
    simAlliance,
    fieldL,
    fieldW,
    project.drivetrain?.maxSpeedMps,
    driveTarget,
    autoPatrol,
    arenaAutoPlay,
    arenaAutoSim,
    describeZoneActions,
    drag,
    landmarks,
    bumperHalfL,
    bumperHalfW,
  ]);

  const toFieldPoint = useCallback(
    (clientX: number, clientY: number, useSnap = true): ZonePoint | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const ctm = svg.getScreenCTM();
      if (!ctm) return null;
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const local = pt.matrixTransform(ctm.inverse());
      const rawX = clamp(local.x, 0, fieldL);
      const rawY = clamp(fieldW - local.y, 0, fieldW);
      const snap = (v: number) =>
        useSnap && snapEnabled ? Math.round(v / 0.05) * 0.05 : v;
      return {
        x: round2(clamp(snap(rawX), 0, fieldL)),
        y: round2(clamp(snap(rawY), 0, fieldW)),
      };
    },
    [fieldL, fieldW, snapEnabled],
  );

  const uniqueZoneName = useCallback(
    (baseName: string) => {
      const used = new Set(userZones.map((z) => z.name.toUpperCase()));
      if (!used.has(baseName)) return baseName;
      let idx = 2;
      while (used.has(`${baseName}_${idx}`)) idx += 1;
      return `${baseName}_${idx}`;
    },
    [userZones],
  );

  const addZoneObject = useCallback(
    (partial: Omit<FieldZone, "id">, openEditor = true) => {
      const id = `zone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const next: FieldZone = {
        ...partial,
        id,
        name: uniqueZoneName(partial.name),
      };
      updateProject((prev) => ({
        ...prev,
        zones: [...(prev.zones ?? []), next],
      }));
      setSelectedZoneId(id);
      setTool("select");
      if (openEditor) setInnerTab("zones");
    },
    [uniqueZoneName, updateProject],
  );

  const createZone = useCallback(
    (shape: ZoneShape, defaultType: ZoneType = "trigger") => {
      addZoneObject({
        name: `ZONE_${zones.length + 1}`,
        type: defaultType,
        shape,
        mirror: "both",
        colorHex: ZONE_META[defaultType].color,
      });
    },
    [addZoneObject, zones.length],
  );

  const updateZone = useCallback(
    (zoneId: string, updater: (prev: FieldZone) => FieldZone) => {
      updateProject((prev) => {
        const list =
          isTutorialDemo && zoneId === TUTORIAL_EXAMPLE_ZONE_ID && (prev.zones ?? []).length === 0
            ? buildTutorialZonePreview(prev)
            : (prev.zones ?? []);
        return {
          ...prev,
          zones: list.map((z) => (z.id === zoneId ? updater(z) : z)),
        };
      });
    },
    [isTutorialDemo, updateProject],
  );

  const deleteZone = useCallback(
    (zoneId: string) => {
      updateProject((prev) => ({
        ...prev,
        zones: (prev.zones ?? []).filter((z) => z.id !== zoneId),
        controls: {
          ...prev.controls,
          pilotPriority: prev.controls.pilotPriority.filter(
            (p) => !(p.source === "zone" && p.zoneId === zoneId),
          ),
        },
        superstructure: {
          ...prev.superstructure,
          transitions: (prev.superstructure.transitions ?? []).filter(
            (tr) => !((tr.condition === "inZone" || tr.condition === "outOfZone") && tr.zoneId === zoneId),
          ),
        },
      }));
      if (selectedZoneId === zoneId) setSelectedZoneId(null);
    },
    [selectedZoneId, updateProject],
  );

  const finishPolygon = useCallback(
    (pts: ZonePoint[]) => {
      if (pts.length < 3) return;
      createZone({ kind: "polygon", vertices: pts });
      setPolyDraft([]);
    },
    [createZone],
  );

  const isSnappingPolyClose =
    mode === "edit" &&
    tool === "polygon" &&
    polyDraft.length >= 3 &&
    cursorField !== null &&
    Math.hypot(cursorField.x - polyDraft[0].x, cursorField.y - polyDraft[0].y) <=
      POLY_CLOSE_SNAP_RADIUS;

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (mode === "simulate") {
      const p = toFieldPoint(e.clientX, e.clientY, false);
      if (p) {
        setAutoPatrol(false);
        setDriveTarget(p);
      }
      return;
    }
    if (mode !== "edit") return;
    const rawP = toFieldPoint(e.clientX, e.clientY, false);
    const p = toFieldPoint(e.clientX, e.clientY);
    if (!p) return;

    if (tool === "rectangle") {
      setDrag({ kind: "drawRect", start: p, current: p });
    } else if (tool === "circle") {
      setDrag({ kind: "drawCircle", center: p, radius: 0.25 });
    } else if (tool === "polygon") {
      if (polyDraft.length >= 3) {
        const first = polyDraft[0];
        if (
          (rawP && Math.hypot(rawP.x - first.x, rawP.y - first.y) <= POLY_CLOSE_SNAP_RADIUS) ||
          Math.hypot(p.x - first.x, p.y - first.y) <= POLY_CLOSE_SNAP_RADIUS
        ) {
          finishPolygon(polyDraft);
          return;
        }
      }
      const last = polyDraft[polyDraft.length - 1];
      if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.05) {
        return;
      }
      setPolyDraft((prev) => [...prev, p]);
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const p = toFieldPoint(e.clientX, e.clientY, mode === "edit");
    if (!p) return;
    setCursorField(p);
    if (!drag) return;

    if (drag.kind === "dragRobot") {
      setRobotPose((prev) => ({
        ...prev,
        x: round2(clamp(p.x, 0.42, fieldL - 0.42)),
        y: round2(clamp(p.y, 0.42, fieldW - 0.42)),
      }));
    } else if (drag.kind === "drawRect") {
      setDrag({ ...drag, current: p });
    } else if (drag.kind === "drawCircle") {
      const r = round2(Math.max(0.1, Math.hypot(p.x - drag.center.x, p.y - drag.center.y)));
      setDrag({ ...drag, radius: r });
    } else if (drag.kind === "moveZone") {
      const dx = p.x - drag.last.x;
      const dy = p.y - drag.last.y;
      if (dx === 0 && dy === 0) return;
      updateZone(drag.zoneId, (z) => ({
        ...z,
        shape: translateShape(z.shape, dx, dy, fieldL, fieldW),
      }));
      setDrag({ ...drag, last: p });
    } else if (drag.kind === "rectCorner") {
      updateZone(drag.zoneId, (z) => {
        if (z.shape.kind !== "rectangle") return z;
        return {
          ...z,
          shape:
            drag.corner === "p1"
              ? { ...z.shape, x1: p.x, y1: p.y }
              : { ...z.shape, x2: p.x, y2: p.y },
        };
      });
    } else if (drag.kind === "circleRadius") {
      updateZone(drag.zoneId, (z) => {
        if (z.shape.kind !== "circle") return z;
        const r = round2(Math.max(0.1, Math.hypot(p.x - z.shape.cx, p.y - z.shape.cy)));
        return { ...z, shape: { ...z.shape, radius: r } };
      });
    } else if (drag.kind === "polyVertex") {
      updateZone(drag.zoneId, (z) => {
        if (z.shape.kind !== "polygon") return z;
        return {
          ...z,
          shape: {
            kind: "polygon",
            vertices: z.shape.vertices.map((v, idx) => (idx === drag.index ? p : v)),
          },
        };
      });
    }
  };

  const handleSvgMouseUp = () => {
    if (!drag) return;
    if (drag.kind === "drawRect") {
      const w = Math.abs(drag.current.x - drag.start.x);
      const h = Math.abs(drag.current.y - drag.start.y);
      if (w >= 0.1 && h >= 0.1) {
        createZone({
          kind: "rectangle",
          x1: Math.min(drag.start.x, drag.current.x),
          y1: Math.min(drag.start.y, drag.current.y),
          x2: Math.max(drag.start.x, drag.current.x),
          y2: Math.max(drag.start.y, drag.current.y),
        });
      }
    } else if (drag.kind === "drawCircle") {
      if (drag.radius >= 0.1) {
        createZone({
          kind: "circle",
          cx: drag.center.x,
          cy: drag.center.y,
          radius: drag.radius,
        });
      }
    }
    setDrag(null);
  };

  const fieldZonesFile = useMemo(
    () => generatedFiles.find((f) => f.path.endsWith("/field/FieldZones.java")) ?? null,
    [generatedFiles],
  );

  const svgRect = (
    r: FieldRect,
    props: React.SVGProps<SVGRectElement>,
  ) => (
    <rect
      x={Math.min(r.x1, r.x2)}
      y={fieldW - Math.max(r.y1, r.y2)}
      width={Math.abs(r.x2 - r.x1)}
      height={Math.abs(r.y2 - r.y1)}
      {...props}
    />
  );

  const renderShapeSvg = (
    shape: ZoneShape,
    color: string,
    opts: {
      dashed?: boolean;
      selected?: boolean;
      activeSim?: boolean;
      label?: string;
    },
  ) => {
    const strokeDasharray = opts.dashed ? "0.22 0.14" : undefined;
    const fillOpacity = opts.dashed
      ? 0.08
      : opts.activeSim
        ? 0.42
        : opts.selected
          ? 0.3
          : 0.18;
    const strokeWidth = opts.activeSim ? 0.085 : opts.selected ? 0.065 : 0.04;
    const center = shapeCenter(shape);

    return (
      <>
        {shape.kind === "rectangle" &&
          svgRect(shape, {
            rx: 0.06,
            fill: color,
            fillOpacity,
            stroke: color,
            strokeWidth,
            strokeDasharray,
          })}
        {shape.kind === "circle" && (
          <circle
            cx={shape.cx}
            cy={fieldW - shape.cy}
            r={shape.radius}
            fill={color}
            fillOpacity={fillOpacity}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeDasharray={strokeDasharray}
          />
        )}
        {shape.kind === "polygon" && (
          <polygon
            points={shape.vertices.map((v) => `${v.x},${fieldW - v.y}`).join(" ")}
            fill={color}
            fillOpacity={fillOpacity}
            stroke={color}
            strokeWidth={strokeWidth}
            strokeDasharray={strokeDasharray}
          />
        )}
        {opts.label && (
          <g className="pointer-events-none select-none">
            <rect
              x={center.x - Math.max(0.7, opts.label.length * 0.088)}
              y={fieldW - center.y - 0.21}
              width={Math.max(1.4, opts.label.length * 0.176)}
              height={0.42}
              rx={0.11}
              fill="#0b0f17"
              fillOpacity={0.86}
              stroke={color}
              strokeOpacity={0.55}
              strokeWidth={0.025}
            />
            <text
              x={center.x}
              y={fieldW - center.y}
              textAnchor="middle"
              dominantBaseline="central"
              fill="#f8fafc"
              fontSize={0.23}
              fontFamily="monospace"
              fontWeight={700}
            >
              {opts.label}
            </text>
          </g>
        )}
      </>
    );
  };

  const gridLinesX = useMemo(() => {
    const xs: number[] = [];
    for (let x = 1; x < fieldL; x += 1) xs.push(x);
    return xs;
  }, [fieldL]);

  const gridLinesY = useMemo(() => {
    const ys: number[] = [];
    for (let y = 1; y < fieldW; y += 1) ys.push(y);
    return ys;
  }, [fieldW]);

  const modeSwitcher = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1 rounded-lg border border-[#22304a] bg-[#0f1624] p-1">
        <button
          type="button"
          onClick={() => {
            setMode("edit");
            setDrag(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-all ${
            mode === "edit"
              ? "bg-[#142c4f] border border-[#60a5fa]/70 text-white shadow-sm"
              : "border border-transparent text-slate-400 hover:text-white"
          }`}
        >
          <MousePointer className="h-3.5 w-3.5" />
          {locale === "pt" ? "Editar Zonas" : "Edit Zones"}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("simulate");
            setPolyDraft([]);
            setDrag(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-all ${
            mode === "simulate"
              ? "bg-[#142c4f] border border-[#60a5fa]/70 text-white shadow-sm"
              : "border border-transparent text-slate-400 hover:text-white"
          }`}
        >
          <Play className="h-3.5 w-3.5 text-emerald-400" />
          {locale === "pt" ? "Simular REBUILT 2026" : "Simulate REBUILT 2026"}
        </button>
      </div>
      {fieldZonesFile && (
        <Button
          size="sm"
          variant={showJava ? "secondary" : "outline"}
          className="h-8 px-2.5 text-xs"
          onClick={() => setShowJava((v) => !v)}
        >
          <Code2 className="h-3.5 w-3.5" />
          FieldZones.java
        </Button>
      )}
    </div>
  );

  const renderOctagonHub = (
    key: string,
    rect: FieldRect,
    alliance: "Blue" | "Red",
  ) => {
    const minX = Math.min(rect.x1, rect.x2);
    const maxX = Math.max(rect.x1, rect.x2);
    const minY = fieldW - Math.max(rect.y1, rect.y2);
    const maxY = fieldW - Math.min(rect.y1, rect.y2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const w = maxX - minX;
    const h = maxY - minY;
    const c = Math.min(w, h) * 0.22;
    const pts = [
      `${minX + c},${minY}`,
      `${maxX - c},${minY}`,
      `${maxX},${minY + c}`,
      `${maxX},${maxY - c}`,
      `${maxX - c},${maxY}`,
      `${minX + c},${maxY}`,
      `${minX},${maxY - c}`,
      `${minX},${minY + c}`,
    ].join(" ");
    const stroke = alliance === "Blue" ? "#60a5fa" : "#f87171";
    const fill = alliance === "Blue" ? "#172e6e" : "#6b1520";
    const ring = alliance === "Blue" ? "#93c5fd" : "#fca5a5";
    return (
      <g key={key} className="pointer-events-none">
        <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={0.05} />
        <circle
          cx={cx}
          cy={cy}
          r={Math.min(w, h) * 0.34}
          fill="#090f1c"
          stroke={ring}
          strokeWidth={0.035}
        />
        <circle
          cx={cx}
          cy={cy}
          r={Math.min(w, h) * 0.19}
          fill="none"
          stroke={stroke}
          strokeOpacity={0.45}
          strokeWidth={0.025}
          strokeDasharray="0.08 0.06"
        />
        {/* Cardinal AprilTag markers */}
        <rect x={minX - 0.02} y={cy - 0.08} width={0.04} height={0.16} fill="#f8fafc" fillOpacity={0.85} />
        <rect x={maxX - 0.02} y={cy - 0.08} width={0.04} height={0.16} fill="#f8fafc" fillOpacity={0.85} />
        <rect x={cx - 0.08} y={minY - 0.02} width={0.16} height={0.04} fill="#f8fafc" fillOpacity={0.85} />
        <rect x={cx - 0.08} y={maxY - 0.02} width={0.16} height={0.04} fill="#f8fafc" fillOpacity={0.85} />
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#f8fafc"
          fontSize={0.2}
          fontFamily="monospace"
          fontWeight={700}
        >
          HUB
        </text>
      </g>
    );
  };

  const renderVerticalWallZone = (
    key: string,
    rect: FieldRect,
    label: string,
    alliance: "Blue" | "Red",
    stroke: string,
    fill: string,
    textOffsetX = 0,
    extra?: React.ReactNode,
  ) => {
    const cx = (rect.x1 + rect.x2) / 2 + textOffsetX;
    const cy = fieldW - (rect.y1 + rect.y2) / 2;
    const rot = alliance === "Blue" ? -90 : 90;
    return (
      <g key={key} className="pointer-events-none">
        {svgRect(rect, {
          rx: 0.05,
          fill,
          fillOpacity: 0.9,
          stroke,
          strokeWidth: 0.04,
        })}
        {extra}
        <text
          x={cx}
          y={cy}
          transform={`rotate(${rot} ${cx} ${cy})`}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#e2e8f0"
          fillOpacity={0.92}
          fontSize={0.175}
          fontFamily="monospace"
          fontWeight={700}
          letterSpacing={0.02}
        >
          {label}
        </text>
      </g>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={locale === "pt" ? "Arena 2026 · REBUILT" : "Arena 2026 · REBUILT"}
        description={
          locale === "pt"
            ? "Desenhe ou use modelos prontos do campo oficial (16,54 m × 8,07 m) e teste seu robô ao vivo."
            : "Draw or apply 2026 REBUILT field presets (16.54 m × 8.07 m) and test your robot live."
        }
        actions={modeSwitcher}
      />

      {!project.drivetrain?.enabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              {locale === "pt"
                ? "Drivetrain desativado no projeto: você já pode simular aqui, mas ative a tração na aba Robô para rodar FieldZones no robô real."
                : "Drivetrain is disabled: you can simulate here, and enable a drivetrain in the Robot tab to wire FieldZones to your real robot."}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={() => setActiveTab("subsystems")}>
            {locale === "pt" ? "Ativar Drivetrain" : "Enable Drivetrain"}
          </Button>
        </div>
      )}

      {isTutorialDemo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-950/25 px-4 py-2 text-xs text-sky-200">
          <span>
            {locale === "pt"
              ? "Demonstração do Tutorial: esta zona exemplo não altera seu projeto a menos que você a aplique."
              : "Tutorial Demo: this example zone does not modify your project unless you apply it."}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2.5 text-xs border-sky-400/50 text-sky-100"
            onClick={() => updateProject(applyTutorialZoneExample)}
          >
            {locale === "pt" ? "Usar no projeto" : "Use in project"}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Blueprint Stage */}
        <Card data-tour="arena-zones" className="xl:col-span-8 overflow-hidden bg-[#0b0f17] border-[#22304a]">
          {/* Compact Blueprint Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#22304a] bg-[#0f1624] px-3.5 py-2.5">
            {mode === "edit" ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#22304a] bg-[#0b0f17] p-0.5">
                  {(
                    [
                      { id: "select", label: tr("Mover", "Move"), icon: <MousePointer className="h-3.5 w-3.5" /> },
                      { id: "rectangle", label: tr("Retângulo", "Rectangle"), icon: <Square className="h-3.5 w-3.5" /> },
                      { id: "circle", label: tr("Círculo", "Circle"), icon: <Circle className="h-3.5 w-3.5" /> },
                      { id: "polygon", label: tr("Polígono", "Polygon"), icon: <Hexagon className="h-3.5 w-3.5" /> },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTool(item.id);
                        setPolyDraft([]);
                      }}
                      className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-all ${
                        tool === item.id
                          ? "border-[#60a5fa]/70 bg-[#142c4f] text-white"
                          : "border-transparent text-slate-400 hover:text-white"
                      }`}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  ))}
                </div>
                {tool === "polygon" && polyDraft.length >= 3 && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 px-2.5 text-xs text-emerald-300"
                    onClick={() => finishPolygon(polyDraft)}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {tr("Fechar (", "Close (")}{polyDraft.length})
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-md border border-[#22304a] bg-[#0b0f17] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setSimAlliance("Blue");
                      setRobotPose({
                        x: round2(Math.min(2.2, fieldL * 0.15)),
                        y: round2(fieldW / 2),
                        thetaRad: 0,
                      });
                    }}
                    className={`rounded px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      simAlliance === "Blue"
                        ? "bg-blue-600/80 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tr("Aliança Azul", "Blue Alliance")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSimAlliance("Red");
                      setRobotPose({
                        x: round2(Math.max(fieldL - 2.2, fieldL * 0.85)),
                        y: round2(fieldW / 2),
                        thetaRad: Math.PI,
                      });
                    }}
                    className={`rounded px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      simAlliance === "Red"
                        ? "bg-rose-600/80 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {tr("Aliança Vermelha", "Red Alliance")}
                  </button>
                </div>
                <Button
                  size="sm"
                  variant={autoPatrol ? "primary" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => {
                    setDriveTarget(null);
                    setArenaAutoPlay(false);
                    setAutoPatrol((v) => !v);
                  }}
                >
                  <Play className="h-3 w-3" />
                  {autoPatrol ? tr("Parar Teste", "Stop Test") : "Testar Zonas"}
                </Button>
                {autoRoutines.length > 0 && (
                  <div className="flex items-center gap-1">
                    {autoRoutines.length > 1 && (
                      <select
                        value={selectedArenaRoutine?.id ?? ""}
                        onChange={(e) => {
                          setArenaAutoId(e.target.value);
                          arenaAutoTimeRef.current = 0;
                        }}
                        className="h-7 rounded border border-[#22304a] bg-[#0b111c] px-2 text-[11px] font-mono text-white"
                      >
                        {autoRoutines.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <Button
                      size="sm"
                      variant={arenaAutoPlay ? "primary" : "outline"}
                      className="h-7 px-2.5 text-xs"
                      onClick={() => {
                        setAutoPatrol(false);
                        setDriveTarget(null);
                        arenaAutoTimeRef.current = 0;
                        setArenaAutoPlay((v) => !v);
                      }}
                    >
                      <Route className="h-3 w-3 text-sky-400" />
                      {arenaAutoPlay ? tr("Parar Auto", "Stop Auto") : tr("Rodar Auto", "Run Auto")}
                    </Button>
                  </div>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setAutoPatrol(false);
                    setArenaAutoPlay(false);
                    arenaAutoTimeRef.current = 0;
                    setDriveTarget(null);
                    setTrail([]);
                    setSimLogs([]);
                    setZoneFlashes({});
                    prevZoneIdsRef.current = new Set();
                    setRobotPose({
                      x:
                        simAlliance === "Blue"
                          ? round2(Math.min(2.2, fieldL * 0.15))
                          : round2(Math.max(fieldL - 2.2, fieldL * 0.85)),
                      y: round2(fieldW / 2),
                      thetaRad: simAlliance === "Blue" ? 0 : Math.PI,
                    });
                  }}
                >
                  <RotateCcw className="h-3 w-3" />
                  {tr("Resetar", "Reset")}
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setShowRebuilt((v) => !v)}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                  showRebuilt
                    ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                    : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                }`}
              >
                REBUILT 2026
              </button>
              {mode === "edit" && (
                <button
                  type="button"
                  onClick={() => setSnapEnabled((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    snapEnabled
                      ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                      : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                  }`}
                >
                  {snapEnabled ? "Snap 5cm" : "Livre"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowMirror((v) => !v)}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                  showMirror
                    ? "bg-[#142c4f]/80 text-[#93c5fd] border-[#3b6bb5]/60"
                    : "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60"
                }`}
              >
                <Eye className="h-3 w-3" />
                {tr("Espelho", "Mirror")}
              </button>
              <input
                ref={bgInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (bgImageUrl) URL.revokeObjectURL(bgImageUrl);
                  setBgImageUrl(URL.createObjectURL(file));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => bgInputRef.current?.click()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-transparent px-2 text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-[#19253d]/60 transition-colors cursor-pointer"
              >
                <ImagePlus className="h-3 w-3" />
                {tr("Imagem", "Image")}
              </button>
              {bgImageUrl && (
                <>
                  <input
                    type="range"
                    min={15}
                    max={95}
                    step={5}
                    value={Math.round(bgOpacity * 100)}
                    onChange={(e) => setBgOpacity(Number(e.target.value) / 100)}
                    className="w-12"
                    title={tr("Opacidade da imagem", "Image opacity")}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7"
                    onClick={() => {
                      URL.revokeObjectURL(bgImageUrl);
                      setBgImageUrl(null);
                    }}
                  >
                    <X className="h-3 w-3 text-slate-400" />
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="relative bg-[#070b12] px-3 py-2.5">
            {mode === "simulate" && simEval.forbiddenAlerts.length > 0 && (
              <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-950/90 px-3 py-1.5 text-xs text-rose-100 shadow-lg backdrop-blur-sm">
                <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
                <span className="font-mono font-semibold">PersistentAlert:</span>
                <span className="whitespace-nowrap">{simEval.forbiddenAlerts[0]}</span>
              </div>
            )}
              <svg
                ref={svgRef}
                viewBox={`-1.1 -0.42 ${fieldL + 1.92} ${fieldW + 0.94}`}
                onMouseDown={handleSvgMouseDown}
                onMouseMove={handleSvgMouseMove}
                onMouseUp={handleSvgMouseUp}
                onMouseLeave={() => {
                  setCursorField(null);
                  if (drag) handleSvgMouseUp();
                }}
                onDoubleClick={() => {
                  if (mode === "edit" && tool === "polygon" && polyDraft.length >= 3) {
                    finishPolygon(polyDraft);
                  }
                }}
                className={`w-full h-auto block select-none ${
                  mode === "simulate"
                    ? "cursor-grab"
                    : tool === "select"
                      ? "cursor-default"
                      : "cursor-crosshair"
                }`}
              >
                <defs>
                  <linearGradient id="carpet-grad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#0f1b38" />
                    <stop offset="25%" stopColor="#0b1322" />
                    <stop offset="75%" stopColor="#0b1322" />
                    <stop offset="100%" stopColor="#26111c" />
                  </linearGradient>
                  <linearGradient id="blue-bump-grad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#172554" />
                    <stop offset="50%" stopColor="#2563eb" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#172554" />
                  </linearGradient>
                  <linearGradient id="red-bump-grad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#450a0a" />
                    <stop offset="50%" stopColor="#dc2626" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#450a0a" />
                  </linearGradient>
                  <marker
                    id="force-arrow-suction"
                    viewBox="0 0 10 10"
                    refX="6"
                    refY="5"
                    markerWidth="4"
                    markerHeight="4"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
                  </marker>
                  <marker
                    id="force-arrow-repel"
                    viewBox="0 0 10 10"
                    refX="6"
                    refY="5"
                    markerWidth="4"
                    markerHeight="4"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="#fb7185" />
                  </marker>
                </defs>

                {/* Carpet base */}
                <rect x={0} y={0} width={fieldL} height={fieldW} fill="url(#carpet-grad)" />

                {/* Alliance Zones soft tint + watermarks */}
                {showRebuilt && (
                  <g className="pointer-events-none select-none">
                    <rect
                      x={0}
                      y={0}
                      width={landmarks.blueAllianceLineX}
                      height={fieldW}
                      fill="#1d4ed8"
                      fillOpacity={0.045}
                    />
                    <rect
                      x={landmarks.redAllianceLineX}
                      y={0}
                      width={fieldL - landmarks.redAllianceLineX}
                      height={fieldW}
                      fill="#dc2626"
                      fillOpacity={0.045}
                    />
                    <text
                      x={landmarks.blueAllianceLineX * 0.52}
                      y={0.42}
                      textAnchor="middle"
                      fill="#60a5fa"
                      fillOpacity={0.24}
                      fontSize={0.22}
                      fontFamily="monospace"
                      fontWeight={700}
                    >
                      BLUE ALLIANCE
                    </text>
                    <text
                      x={(fieldL + landmarks.redAllianceLineX) / 2 - 0.1}
                      y={0.42}
                      textAnchor="middle"
                      fill="#f87171"
                      fillOpacity={0.24}
                      fontSize={0.22}
                      fontFamily="monospace"
                      fontWeight={700}
                    >
                      RED ALLIANCE
                    </text>
                  </g>
                )}

                {bgImageUrl && (
                  <image
                    href={bgImageUrl}
                    x={0}
                    y={0}
                    width={fieldL}
                    height={fieldW}
                    preserveAspectRatio="none"
                    opacity={bgOpacity}
                  />
                )}

                {/* 1m Grid & Metric Rulers */}
                <text
                  x={0}
                  y={fieldW + 0.3}
                  textAnchor="middle"
                  fill="#475569"
                  fontSize={0.175}
                  fontFamily="monospace"
                >
                  0m
                </text>
                {gridLinesX.map((x) => (
                  <g key={`gx-${x}`}>
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={fieldW}
                      stroke="#1e2d4a"
                      strokeOpacity={0.32}
                      strokeWidth={0.02}
                    />
                    {x % 2 === 0 && (
                      <>
                        <line
                          x1={x}
                          y1={fieldW}
                          x2={x}
                          y2={fieldW + 0.1}
                          stroke="#334155"
                          strokeWidth={0.025}
                        />
                        <text
                          x={x}
                          y={fieldW + 0.3}
                          textAnchor="middle"
                          fill="#475569"
                          fontSize={0.175}
                          fontFamily="monospace"
                        >
                          {x}m
                        </text>
                      </>
                    )}
                  </g>
                ))}
                {gridLinesY.map((y) => (
                  <g key={`gy-${y}`}>
                    <line
                      x1={0}
                      y1={fieldW - y}
                      x2={fieldL}
                      y2={fieldW - y}
                      stroke="#1e2d4a"
                      strokeOpacity={0.32}
                      strokeWidth={0.02}
                    />
                    {y % 2 === 0 && (
                      <>
                        <line
                          x1={-0.68}
                          y1={fieldW - y}
                          x2={-0.6}
                          y2={fieldW - y}
                          stroke="#334155"
                          strokeWidth={0.025}
                        />
                        <text
                          x={-0.88}
                          y={fieldW - y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#475569"
                          fontSize={0.175}
                          fontFamily="monospace"
                        >
                          {y}m
                        </text>
                      </>
                    )}
                  </g>
                ))}

                {/* 2026 REBUILT Field Elements */}
                {showRebuilt && (
                  <g className="pointer-events-none select-none" opacity={0.76}>
                    {/* Driver Station Bays */}
                    {[0, 1, 2].map((slot) => {
                      const slotY = (fieldW / 3) * slot + fieldW / 6;
                      return (
                        <g key={`ds-${slot}`}>
                          <rect
                            x={-0.52}
                            y={slotY - 0.55}
                            width={0.34}
                            height={1.1}
                            rx={0.05}
                            fill="#0f1f44"
                            stroke="#3b82f6"
                            strokeOpacity={0.55}
                            strokeWidth={0.03}
                          />
                          <text
                            x={-0.35}
                            y={slotY}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#93c5fd"
                            fontSize={0.18}
                            fontFamily="monospace"
                            fontWeight={700}
                          >
                            B{3 - slot}
                          </text>
                          <rect
                            x={fieldL + 0.18}
                            y={slotY - 0.55}
                            width={0.34}
                            height={1.1}
                            rx={0.05}
                            fill="#3f101a"
                            stroke="#ef4444"
                            strokeOpacity={0.55}
                            strokeWidth={0.03}
                          />
                          <text
                            x={fieldL + 0.35}
                            y={slotY}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#fca5a5"
                            fontSize={0.18}
                            fontFamily="monospace"
                            fontWeight={700}
                          >
                            R{slot + 1}
                          </text>
                        </g>
                      );
                    })}

                    {/* Alliance starting lines & center line */}
                    <line
                      x1={landmarks.blueAllianceLineX}
                      y1={0}
                      x2={landmarks.blueAllianceLineX}
                      y2={fieldW}
                      stroke="#3b82f6"
                      strokeOpacity={0.45}
                      strokeWidth={0.04}
                    />
                    <line
                      x1={landmarks.redAllianceLineX}
                      y1={0}
                      x2={landmarks.redAllianceLineX}
                      y2={fieldW}
                      stroke="#ef4444"
                      strokeOpacity={0.45}
                      strokeWidth={0.04}
                    />
                    <line
                      x1={landmarks.centerX}
                      y1={0}
                      x2={landmarks.centerX}
                      y2={fieldW}
                      stroke="#334155"
                      strokeWidth={0.04}
                      strokeDasharray="0.24 0.18"
                    />

                    {/* Neutral Zone FUEL cluster (4 x 6 symmetrical grid) */}
                    {svgRect(landmarks.neutralFuelZone, {
                      rx: 0.14,
                      fill: "#eab308",
                      fillOpacity: 0.045,
                      stroke: "#eab308",
                      strokeOpacity: 0.28,
                      strokeWidth: 0.03,
                      strokeDasharray: "0.18 0.14",
                    })}
                    {[0, 1, 2, 3, 4, 5].map((row) =>
                      [-0.48, -0.16, 0.16, 0.48].map((dx, col) => (
                        <circle
                          key={`nf-${row}-${col}`}
                          cx={landmarks.centerX + dx}
                          cy={fieldW / 2 - 1.5 + row * 0.6}
                          r={0.075}
                          fill="#facc15"
                          fillOpacity={0.62}
                          stroke="#fef08a"
                          strokeOpacity={0.45}
                          strokeWidth={0.018}
                        />
                      )),
                    )}
                    <text
                      x={landmarks.centerX}
                      y={0.42}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fillOpacity={0.55}
                      fontSize={0.22}
                      fontFamily="monospace"
                      fontWeight={700}
                    >
                      NEUTRAL ZONE · FUEL
                    </text>

                    {/* Trenches (gantry pass-throughs with 4 corner pillars) */}
                    {landmarks.blueTrenches.map((t, i) => {
                      const cx = (t.x1 + t.x2) / 2;
                      const cy = fieldW - (t.y1 + t.y2) / 2;
                      const topY = fieldW - Math.max(t.y1, t.y2);
                      const botY = fieldW - Math.min(t.y1, t.y2);
                      return (
                        <g key={`blue-trench-${i}`}>
                          {svgRect(t, {
                            rx: 0.05,
                            fill: "#0d1b36",
                            stroke: "#60a5fa",
                            strokeWidth: 0.04,
                          })}
                          <line x1={t.x1} y1={topY + 0.12} x2={t.x2} y2={topY + 0.12} stroke="#93c5fd" strokeOpacity={0.45} strokeWidth={0.05} />
                          <line x1={t.x1} y1={botY - 0.12} x2={t.x2} y2={botY - 0.12} stroke="#93c5fd" strokeOpacity={0.45} strokeWidth={0.05} />
                          <line x1={t.x1 + 0.1} y1={cy} x2={t.x2 - 0.1} y2={cy} stroke="#3b82f6" strokeOpacity={0.35} strokeWidth={0.025} strokeDasharray="0.14 0.1" />
                          <rect x={t.x1 + 0.04} y={topY + 0.04} width={0.12} height={0.12} fill="#93c5fd" fillOpacity={0.75} />
                          <rect x={t.x2 - 0.16} y={topY + 0.04} width={0.12} height={0.12} fill="#93c5fd" fillOpacity={0.75} />
                          <rect x={t.x1 + 0.04} y={botY - 0.16} width={0.12} height={0.12} fill="#93c5fd" fillOpacity={0.75} />
                          <rect x={t.x2 - 0.16} y={botY - 0.16} width={0.12} height={0.12} fill="#93c5fd" fillOpacity={0.75} />
                          <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="#bfdbfe" fontSize={0.19} fontFamily="monospace" fontWeight={700}>
                            TRENCH
                          </text>
                        </g>
                      );
                    })}
                    {landmarks.redTrenches.map((t, i) => {
                      const cx = (t.x1 + t.x2) / 2;
                      const cy = fieldW - (t.y1 + t.y2) / 2;
                      const topY = fieldW - Math.max(t.y1, t.y2);
                      const botY = fieldW - Math.min(t.y1, t.y2);
                      return (
                        <g key={`red-trench-${i}`}>
                          {svgRect(t, {
                            rx: 0.05,
                            fill: "#291019",
                            stroke: "#f87171",
                            strokeWidth: 0.04,
                          })}
                          <line x1={t.x1} y1={topY + 0.12} x2={t.x2} y2={topY + 0.12} stroke="#fca5a5" strokeOpacity={0.45} strokeWidth={0.05} />
                          <line x1={t.x1} y1={botY - 0.12} x2={t.x2} y2={botY - 0.12} stroke="#fca5a5" strokeOpacity={0.45} strokeWidth={0.05} />
                          <line x1={t.x1 + 0.1} y1={cy} x2={t.x2 - 0.1} y2={cy} stroke="#ef4444" strokeOpacity={0.35} strokeWidth={0.025} strokeDasharray="0.14 0.1" />
                          <rect x={t.x1 + 0.04} y={topY + 0.04} width={0.12} height={0.12} fill="#fca5a5" fillOpacity={0.75} />
                          <rect x={t.x2 - 0.16} y={topY + 0.04} width={0.12} height={0.12} fill="#fca5a5" fillOpacity={0.75} />
                          <rect x={t.x1 + 0.04} y={botY - 0.16} width={0.12} height={0.12} fill="#fca5a5" fillOpacity={0.75} />
                          <rect x={t.x2 - 0.16} y={botY - 0.16} width={0.12} height={0.12} fill="#fca5a5" fillOpacity={0.75} />
                          <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="#fecaca" fontSize={0.19} fontFamily="monospace" fontWeight={700}>
                            TRENCH
                          </text>
                        </g>
                      );
                    })}

                    {/* Bumps (two-slope speed ramps with incline chevrons) */}
                    {landmarks.blueBumps.map((b, i) => {
                      const cx = (b.x1 + b.x2) / 2;
                      const cy = fieldW - (b.y1 + b.y2) / 2;
                      const topY = fieldW - Math.max(b.y1, b.y2);
                      const botY = fieldW - Math.min(b.y1, b.y2);
                      return (
                        <g key={`blue-bump-${i}`}>
                          {svgRect(b, {
                            rx: 0.04,
                            fill: "url(#blue-bump-grad)",
                            stroke: "#475569",
                            strokeWidth: 0.035,
                          })}
                          <line x1={cx} y1={topY + 0.06} x2={cx} y2={botY - 0.06} stroke="#93c5fd" strokeOpacity={0.5} strokeWidth={0.04} />
                          <text x={cx - 0.25} y={topY + 0.35} textAnchor="middle" fill="#93c5fd" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">›</text>
                          <text x={cx + 0.25} y={topY + 0.35} textAnchor="middle" fill="#93c5fd" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">‹</text>
                          <text x={cx - 0.25} y={botY - 0.25} textAnchor="middle" fill="#93c5fd" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">›</text>
                          <text x={cx + 0.25} y={botY - 0.25} textAnchor="middle" fill="#93c5fd" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">‹</text>
                          <rect x={cx - 0.36} y={cy - 0.15} width={0.72} height={0.3} rx={0.06} fill="#0b1220" fillOpacity={0.75} />
                          <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="#cbd5e1" fontSize={0.18} fontFamily="monospace" fontWeight={700}>
                            BUMP
                          </text>
                        </g>
                      );
                    })}
                    {landmarks.redBumps.map((b, i) => {
                      const cx = (b.x1 + b.x2) / 2;
                      const cy = fieldW - (b.y1 + b.y2) / 2;
                      const topY = fieldW - Math.max(b.y1, b.y2);
                      const botY = fieldW - Math.min(b.y1, b.y2);
                      return (
                        <g key={`red-bump-${i}`}>
                          {svgRect(b, {
                            rx: 0.04,
                            fill: "url(#red-bump-grad)",
                            stroke: "#475569",
                            strokeWidth: 0.035,
                          })}
                          <line x1={cx} y1={topY + 0.06} x2={cx} y2={botY - 0.06} stroke="#fca5a5" strokeOpacity={0.5} strokeWidth={0.04} />
                          <text x={cx - 0.25} y={topY + 0.35} textAnchor="middle" fill="#fca5a5" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">›</text>
                          <text x={cx + 0.25} y={topY + 0.35} textAnchor="middle" fill="#fca5a5" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">‹</text>
                          <text x={cx - 0.25} y={botY - 0.25} textAnchor="middle" fill="#fca5a5" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">›</text>
                          <text x={cx + 0.25} y={botY - 0.25} textAnchor="middle" fill="#fca5a5" fillOpacity={0.55} fontSize={0.22} fontFamily="monospace">‹</text>
                          <rect x={cx - 0.36} y={cy - 0.15} width={0.72} height={0.3} rx={0.06} fill="#0b1220" fillOpacity={0.75} />
                          <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="#cbd5e1" fontSize={0.18} fontFamily="monospace" fontWeight={700}>
                            BUMP
                          </text>
                        </g>
                      );
                    })}

                    {/* Hubs */}
                    {renderOctagonHub("blue-hub", landmarks.blueHub, "Blue")}
                    {renderOctagonHub("red-hub", landmarks.redHub, "Red")}

                    {/* Towers with 3 climbing rungs + AprilTag ticks */}
                    {[
                      { key: "blue-tower", side: "Blue", rect: landmarks.blueTower, fill: "#172554", stroke: "#60a5fa", rung: "#93c5fd" },
                      { key: "red-tower", side: "Red", rect: landmarks.redTower, fill: "#450a0a", stroke: "#f87171", rung: "#fca5a5" },
                    ].map((tw) => {
                      const cx = (tw.rect.x1 + tw.rect.x2) / 2;
                      const cy = fieldW - (tw.rect.y1 + tw.rect.y2) / 2;
                      const topY = fieldW - Math.max(tw.rect.y1, tw.rect.y2);
                      const botY = fieldW - Math.min(tw.rect.y1, tw.rect.y2);
                      const faceX = tw.side === "Blue" ? tw.rect.x2 - 0.02 : tw.rect.x1 - 0.02;
                      return (
                        <g key={tw.key}>
                          {svgRect(tw.rect, { rx: 0.05, fill: tw.fill, stroke: tw.stroke, strokeWidth: 0.04 })}
                          <line x1={tw.rect.x1 + 0.25} y1={topY + 0.14} x2={tw.rect.x2 - 0.15} y2={topY + 0.14} stroke={tw.rung} strokeOpacity={0.55} strokeWidth={0.04} />
                          <line x1={tw.rect.x1 + 0.25} y1={cy - 0.24} x2={tw.rect.x2 - 0.15} y2={cy - 0.24} stroke={tw.rung} strokeOpacity={0.35} strokeWidth={0.03} />
                          <line x1={tw.rect.x1 + 0.25} y1={botY - 0.14} x2={tw.rect.x2 - 0.15} y2={botY - 0.14} stroke={tw.rung} strokeOpacity={0.55} strokeWidth={0.04} />
                          <rect x={faceX} y={cy - 0.22} width={0.04} height={0.14} fill="#f8fafc" fillOpacity={0.85} />
                          <rect x={faceX} y={cy + 0.08} width={0.04} height={0.14} fill="#f8fafc" fillOpacity={0.85} />
                          <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="#e2e8f0" fontSize={0.19} fontFamily="monospace" fontWeight={700}>
                            TOWER
                          </text>
                        </g>
                      );
                    })}

                    {/* Depots (vertical label shifted to wall + 4 FUEL dots) */}
                    {renderVerticalWallZone(
                      "blue-depot",
                      landmarks.blueDepot,
                      "DEPOT",
                      "Blue",
                      "#eab308",
                      "#1e293b",
                      -0.12,
                      <g>
                        {[0.18, 0.39, 0.6, 0.81].map((dy, i) => (
                          <circle
                            key={`bd-${i}`}
                            cx={landmarks.blueDepot.x2 - 0.16}
                            cy={fieldW - (landmarks.blueDepot.y1 + dy * 1.05)}
                            r={0.06}
                            fill="#facc15"
                            fillOpacity={0.8}
                          />
                        ))}
                      </g>,
                    )}
                    {renderVerticalWallZone(
                      "red-depot",
                      landmarks.redDepot,
                      "DEPOT",
                      "Red",
                      "#eab308",
                      "#1e293b",
                      0.12,
                      <g>
                        {[0.18, 0.39, 0.6, 0.81].map((dy, i) => (
                          <circle
                            key={`rd-${i}`}
                            cx={landmarks.redDepot.x1 + 0.16}
                            cy={fieldW - (landmarks.redDepot.y1 + dy * 1.05)}
                            r={0.06}
                            fill="#facc15"
                            fillOpacity={0.8}
                          />
                        ))}
                      </g>,
                    )}

                    {/* Outposts (vertical label so it never overflows) */}
                    {renderVerticalWallZone(
                      "blue-outpost",
                      landmarks.blueOutpost,
                      "OUTPOST",
                      "Blue",
                      "#38bdf8",
                      "#0f1f38",
                    )}
                    {renderVerticalWallZone(
                      "red-outpost",
                      landmarks.redOutpost,
                      "OUTPOST",
                      "Red",
                      "#fb7185",
                      "#34101c",
                    )}
                  </g>
                )}

                {/* Perimeter walls & Origin */}
                <rect x={0} y={0} width={0.12} height={fieldW} fill="#3b82f6" />
                <rect x={fieldL - 0.12} y={0} width={0.12} height={fieldW} fill="#ef4444" />
                <rect
                  x={0}
                  y={0}
                  width={fieldL}
                  height={fieldW}
                  fill="none"
                  stroke="#3b6bb5"
                  strokeWidth={0.05}
                />
                <circle cx={0.12} cy={fieldW - 0.12} r={0.11} fill="#60a5fa" />

                {/* Mirrored Red / Opposite previews */}
                {showMirror &&
                  zones.map((z) => {
                    if (z.mirror === "none") return null;
                    const color = z.colorHex ?? ZONE_META[z.type].color;
                    const mirrored = mirrorShape(z.shape, z.mirror, fieldL, fieldW);
                    return (
                      <g key={`mirror-${z.id}`} className="pointer-events-none" opacity={0.65}>
                        {renderShapeSvg(mirrored, color, { dashed: true })}
                      </g>
                    );
                  })}

                {/* Auto preview path inside Arena Simulator */}
                {mode === "simulate" &&
                  arenaAutoPlay &&
                  arenaAutoSim.segments.map((seg, idx) => {
                    if (seg.kind !== "path" || !seg.trajectory || seg.trajectory.states.length < 2) {
                      return null;
                    }
                    const ptsStr = seg.trajectory.states
                      .map((st) => {
                        const sx = simAlliance === "Red" ? fieldL - st.x : st.x;
                        const sy = simAlliance === "Red" ? fieldW - st.y : st.y;
                        return `${sx},${fieldW - sy}`;
                      })
                      .join(" ");
                    return (
                      <polyline
                        key={`arena-auto-seg-${idx}`}
                        points={ptsStr}
                        fill="none"
                        stroke="#38bdf8"
                        strokeOpacity={0.55}
                        strokeWidth={0.06}
                        strokeDasharray="0.18 0.1"
                        className="pointer-events-none"
                      />
                    );
                  })}

                {/* User Zones */}
                {zones.map((z) => {
                  const isSel = z.id === activeZoneId;
                  const isActiveSim =
                    mode === "simulate" && simEval.activeZones.some((az) => az.id === z.id);
                  const flash = mode === "simulate" ? zoneFlashes[z.id] : undefined;
                  const color = z.colorHex ?? ZONE_META[z.type].color;
                  const activeShape =
                    mode === "simulate" && simAlliance === "Red"
                      ? mirrorShape(z.shape, z.mirror, fieldL, fieldW)
                      : z.shape;
                  const centerPt = shapeCenter(activeShape);
                  return (
                    <g
                      key={z.id}
                      onMouseDown={(e) => {
                        if (mode !== "edit" || tool !== "select") return;
                        e.stopPropagation();
                        setSelectedZoneId(z.id);
                        const p = toFieldPoint(e.clientX, e.clientY);
                        if (p) setDrag({ kind: "moveZone", zoneId: z.id, last: p });
                      }}
                      className={mode === "edit" && tool === "select" ? "cursor-move" : undefined}
                    >
                      {renderShapeSvg(z.shape, color, {
                        selected: isSel && mode === "edit",
                        activeSim: isActiveSim,
                        label: z.name,
                      })}
                      {(isActiveSim || flash) && (
                        <g className="pointer-events-none">
                          {flash && (
                            <circle
                              cx={centerPt.x}
                              cy={fieldW - centerPt.y}
                              r={0.55}
                              fill="none"
                              stroke={color}
                              strokeWidth={0.07}
                              className="animate-ping"
                            />
                          )}
                          {(flash?.label || describeZoneActions(z, "enteredZone")[0]) && (
                            <g>
                              <rect
                                x={clamp(centerPt.x - 1.25, 0.05, fieldL - 2.55)}
                                y={Math.max(0.05, fieldW - centerPt.y - 0.62)}
                                width={2.5}
                                height={0.32}
                                rx={0.07}
                                fill="#082f49"
                                fillOpacity={0.94}
                                stroke={color}
                                strokeWidth={0.03}
                              />
                              <text
                                x={clamp(centerPt.x, 1.3, fieldL - 1.3)}
                                y={Math.max(0.21, fieldW - centerPt.y - 0.46)}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fill="#e0f2fe"
                                fontSize={0.16}
                                fontFamily="monospace"
                                fontWeight={700}
                              >
                                ⚡ {flash?.label ?? describeZoneActions(z, "enteredZone")[0]}
                              </text>
                            </g>
                          )}
                        </g>
                      )}

                      {mode === "edit" && isSel && tool === "select" && z.shape.kind === "rectangle" && (
                        <>
                          {(
                            [
                              { key: "p1", x: z.shape.x1, y: z.shape.y1 },
                              { key: "p2", x: z.shape.x2, y: z.shape.y2 },
                            ] as const
                          ).map((h) => (
                            <circle
                              key={h.key}
                              cx={h.x}
                              cy={fieldW - h.y}
                              r={0.15}
                              fill="#f8fafc"
                              stroke={color}
                              strokeWidth={0.05}
                              className="cursor-nwse-resize"
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                setDrag({
                                  kind: "rectCorner",
                                  zoneId: z.id,
                                  corner: h.key,
                                });
                              }}
                            />
                          ))}
                        </>
                      )}

                      {mode === "edit" && isSel && tool === "select" && z.shape.kind === "circle" && (
                        <circle
                          cx={clamp(z.shape.cx + z.shape.radius, 0, fieldL)}
                          cy={fieldW - z.shape.cy}
                          r={0.15}
                          fill="#f8fafc"
                          stroke={color}
                          strokeWidth={0.05}
                          className="cursor-ew-resize"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDrag({ kind: "circleRadius", zoneId: z.id });
                          }}
                        />
                      )}

                      {mode === "edit" && isSel && tool === "select" && z.shape.kind === "polygon" && (
                        <>
                          {z.shape.vertices.map((v, vIdx) => (
                            <circle
                              key={vIdx}
                              cx={v.x}
                              cy={fieldW - v.y}
                              r={0.14}
                              fill="#f8fafc"
                              stroke={color}
                              strokeWidth={0.05}
                              className="cursor-pointer"
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                setDrag({
                                  kind: "polyVertex",
                                  zoneId: z.id,
                                  index: vIdx,
                                });
                              }}
                            />
                          ))}
                        </>
                      )}
                    </g>
                  );
                })}

                {/* Active drawing previews */}
                {drag?.kind === "drawRect" &&
                  renderShapeSvg(
                    {
                      kind: "rectangle",
                      x1: drag.start.x,
                      y1: drag.start.y,
                      x2: drag.current.x,
                      y2: drag.current.y,
                    },
                    "#60a5fa",
                    { dashed: true },
                  )}
                {drag?.kind === "drawCircle" &&
                  renderShapeSvg(
                    {
                      kind: "circle",
                      cx: drag.center.x,
                      cy: drag.center.y,
                      radius: drag.radius,
                    },
                    "#60a5fa",
                    { dashed: true },
                  )}
                {mode === "edit" && tool === "polygon" && polyDraft.length > 0 && (() => {
                  const firstPt = polyDraft[0];
                  const previewPoint = isSnappingPolyClose ? firstPt : cursorField;
                  return (
                    <g>
                      <g className="pointer-events-none">
                        {isSnappingPolyClose ? (
                          <polygon
                            points={polyDraft.map((v) => `${v.x},${fieldW - v.y}`).join(" ")}
                            fill="#34d399"
                            fillOpacity={0.18}
                            stroke="#34d399"
                            strokeWidth={0.055}
                          />
                        ) : (
                          <polyline
                            points={[...polyDraft, ...(previewPoint ? [previewPoint] : [])]
                              .map((v) => `${v.x},${fieldW - v.y}`)
                              .join(" ")}
                            fill="none"
                            stroke="#60a5fa"
                            strokeWidth={0.05}
                            strokeDasharray="0.2 0.12"
                          />
                        )}
                        {polyDraft.length >= 3 && (
                          <circle
                            cx={firstPt.x}
                            cy={fieldW - firstPt.y}
                            r={isSnappingPolyClose ? 0.36 : 0.28}
                            fill="#34d399"
                            fillOpacity={isSnappingPolyClose ? 0.28 : 0.14}
                            stroke="#34d399"
                            strokeOpacity={isSnappingPolyClose ? 0.95 : 0.65}
                            strokeWidth={0.04}
                          />
                        )}
                        {polyDraft.map((v, idx) => (
                          <circle
                            key={idx}
                            cx={v.x}
                            cy={fieldW - v.y}
                            r={idx === 0 ? (isSnappingPolyClose ? 0.2 : 0.16) : 0.12}
                            fill={idx === 0 ? "#34d399" : "#93c5fd"}
                          />
                        ))}
                        {isSnappingPolyClose && (
                          <g>
                            <rect
                              x={clamp(firstPt.x - 0.55, 0.1, fieldL - 1.2)}
                              y={Math.max(0.1, fieldW - firstPt.y - 0.72)}
                              width={1.1}
                              height={0.34}
                              rx={0.08}
                              fill="#064e3b"
                              stroke="#34d399"
                              strokeWidth={0.025}
                            />
                            <text
                              x={clamp(firstPt.x, 0.65, fieldL - 0.65)}
                              y={Math.max(0.27, fieldW - firstPt.y - 0.55)}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill="#ecfdf5"
                              fontSize={0.18}
                              fontFamily="monospace"
                              fontWeight={700}
                            >
                              {locale === "pt" ? "Fechar" : "Close"}
                            </text>
                          </g>
                        )}
                      </g>
                      {polyDraft.length >= 3 && (
                        <circle
                          cx={firstPt.x}
                          cy={fieldW - firstPt.y}
                          r={POLY_CLOSE_SNAP_RADIUS}
                          fill="transparent"
                          className="cursor-pointer"
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            finishPolygon(polyDraft);
                          }}
                        />
                      )}
                    </g>
                  );
                })()}

                {/* Simulation Breadcrumb Trail & Click-to-Drive Target */}
                {mode === "simulate" && trail.length > 1 && (
                  <g className="pointer-events-none">
                    {trail.slice(1).map((pt, idx) => {
                      const prevPt = trail[idx];
                      return (
                        <line
                          key={`tr-${idx}`}
                          x1={prevPt.x}
                          y1={fieldW - prevPt.y}
                          x2={pt.x}
                          y2={fieldW - pt.y}
                          stroke={pt.color}
                          strokeOpacity={0.35 + (idx / trail.length) * 0.5}
                          strokeWidth={0.07}
                          strokeLinecap="round"
                        />
                      );
                    })}
                  </g>
                )}

                {mode === "simulate" && driveTarget && (
                  <g className="pointer-events-none">
                    <line
                      x1={robotPose.x}
                      y1={fieldW - robotPose.y}
                      x2={driveTarget.x}
                      y2={fieldW - driveTarget.y}
                      stroke="#38bdf8"
                      strokeOpacity={0.6}
                      strokeWidth={0.04}
                      strokeDasharray="0.18 0.12"
                    />
                    <circle
                      cx={driveTarget.x}
                      cy={fieldW - driveTarget.y}
                      r={0.22}
                      fill="#38bdf8"
                      fillOpacity={0.2}
                      stroke="#38bdf8"
                      strokeWidth={0.04}
                    />
                  </g>
                )}

                {/* Simulated FRC Robot */}
                {mode === "simulate" && (() => {
                  const activeColor = simEval.currentZone
                    ? (simEval.currentZone.colorHex ?? ZONE_META[simEval.currentZone.type].color)
                    : null;
                  return (
                    <g
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setAutoPatrol(false);
                        setDriveTarget(null);
                        setDrag({ kind: "dragRobot" });
                      }}
                      className="cursor-grab active:cursor-grabbing"
                    >
                      {activeColor && (
                        <circle
                          cx={robotPose.x}
                          cy={fieldW - robotPose.y}
                          r={0.68}
                          fill={activeColor}
                          fillOpacity={0.22}
                          stroke={activeColor}
                          strokeOpacity={0.7}
                          strokeWidth={0.03}
                        />
                      )}
                      <g
                        transform={`translate(${robotPose.x}, ${fieldW - robotPose.y}) rotate(${(-robotPose.thetaRad * 180) / Math.PI})`}
                      >
                        <rect
                          x={-0.42}
                          y={-0.42}
                          width={0.84}
                          height={0.84}
                          rx={0.09}
                          fill="#0f172a"
                          stroke={simAlliance === "Blue" ? "#3b82f6" : "#ef4444"}
                          strokeWidth={0.11}
                        />
                        <rect
                          x={-0.28}
                          y={-0.28}
                          width={0.56}
                          height={0.56}
                          rx={0.04}
                          fill="#1e293b"
                        />
                        <polygon
                          points="0.34,0 0.1,-0.13 0.1,0.13"
                          fill="#f8fafc"
                        />
                        <text
                          x={-0.06}
                          y={0}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#cbd5e1"
                          fontSize={0.17}
                          fontFamily="monospace"
                          fontWeight={700}
                        >
                          #{project.project.teamNumber}
                        </text>
                      </g>

                      {/* Magnet Border Snap Link (bumper perimeter -> zone perimeter) */}
                      {simEval.magnetSnap && (
                        <g className="pointer-events-none">
                          <line
                            x1={simEval.magnetSnap.fromBorder.x}
                            y1={fieldW - simEval.magnetSnap.fromBorder.y}
                            x2={simEval.magnetSnap.toZone.x}
                            y2={fieldW - simEval.magnetSnap.toZone.y}
                            stroke="#c084fc"
                            strokeWidth={0.075}
                            strokeDasharray="0.12 0.08"
                          />
                          <circle
                            cx={simEval.magnetSnap.fromBorder.x}
                            cy={fieldW - simEval.magnetSnap.fromBorder.y}
                            r={0.09}
                            fill="#e879f9"
                          />
                          <circle
                            cx={simEval.magnetSnap.toZone.x}
                            cy={fieldW - simEval.magnetSnap.toZone.y}
                            r={0.09}
                            fill="#c084fc"
                          />
                        </g>
                      )}

                      {/* Suction / Repulsion force vector arrow */}
                      {Math.hypot(simEval.forceVec.x, simEval.forceVec.y) > 0.02 && (() => {
                        const hasRepel = simEval.activeZones.some(
                          (z) => z.type === "repulsion" || z.type === "forbidden",
                        );
                        const hasMagnet = Boolean(simEval.magnetSnap);
                        return (
                          <line
                            x1={robotPose.x}
                            y1={fieldW - robotPose.y}
                            x2={robotPose.x + simEval.forceVec.x * 1.4}
                            y2={fieldW - (robotPose.y + simEval.forceVec.y * 1.4)}
                            stroke={hasRepel ? "#fb7185" : hasMagnet ? "#c084fc" : "#34d399"}
                            strokeWidth={0.075}
                            strokeLinecap="round"
                            markerEnd={hasRepel ? "url(#force-arrow-repel)" : "url(#force-arrow-suction)"}
                            className="pointer-events-none"
                          />
                        );
                      })()}
                    </g>
                  );
                })()}

                {/* Teleop AD* Real-Time Pose Targets from Controls */}
                {(project.drivetrain?.teleopPathfinding ?? [])
                  .filter((tp) => tp.mode === "pose")
                  .map((tp) => {
                    const dispX = simAlliance === "Red" && tp.allianceFlip ? fieldL - tp.x : tp.x;
                    const dispY = simAlliance === "Red" && tp.allianceFlip ? fieldW - tp.y : tp.y;
                    return (
                      <g
                        key={`adstar-${tp.id}`}
                        className={mode === "simulate" ? "cursor-pointer" : "pointer-events-none"}
                        onClick={(e) => {
                          if (mode !== "simulate") return;
                          e.stopPropagation();
                          setAutoPatrol(false);
                          setDriveTarget({ x: dispX, y: dispY });
                        }}
                      >
                        <circle
                          cx={dispX}
                          cy={fieldW - dispY}
                          r={0.22}
                          fill="#0ea5e9"
                          fillOpacity={0.25}
                          stroke="#38bdf8"
                          strokeWidth={0.045}
                        />
                        <text
                          x={dispX}
                          y={fieldW - dispY - 0.32}
                          textAnchor="middle"
                          fill="#bae6fd"
                          fontSize={0.18}
                          fontFamily="monospace"
                          fontWeight={700}
                        >
                          AD* {tp.name}
                        </text>
                      </g>
                    );
                  })}
              </svg>
            </div>

            {/* Clean Card Footer: Legend & Live Coordinate */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#22304a] bg-[#0f1624] px-4 py-2 text-[11px] text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                {(Object.keys(ZONE_META) as ZoneType[]).map((zt) => (
                  <span key={zt} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: ZONE_META[zt].color }}
                    />
                    <span>{ZONE_META[zt].label[locale]}</span>
                  </span>
                ))}
              </div>
              <span className="font-mono tabular-nums text-slate-300">
                {mode === "simulate"
                  ? tr(`Pose: (${robotPose.x.toFixed(2)}m, ${robotPose.y.toFixed(2)}m) · Clique no campo para dirigir · WASD/Setas + Q/E`, `Pose: (${robotPose.x.toFixed(2)}m, ${robotPose.y.toFixed(2)}m) · Click the field to drive · WASD/Arrows + Q/E`)
                  : cursorField
                    ? `${
                        tool === "polygon" && polyDraft.length >= 3
                          ? isSnappingPolyClose
                            ? "Clique para fechar a zona · "
                            : "Aproxime do ponto verde para fechar · "
                          : ""
                      }X: ${cursorField.x.toFixed(2)} m · Y: ${cursorField.y.toFixed(2)} m`
                    : `${fieldL} m × ${fieldW} m`}
              </span>
            </div>
        </Card>

        {/* Right: Live Simulation Telemetry (when Simulating) or 2-Tab Editor */}
        {mode === "simulate" ? (
          <Card className="xl:col-span-4 overflow-hidden">
            <CardHeader className="border-b border-[#22304a] px-4 py-3 flex-row items-center justify-between space-y-0">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-semibold text-white">
                  {locale === "pt" ? "Telemetria ao Vivo · Zonas" : "Live Zone Telemetry"}
                </span>
              </div>
              <Badge variant={simEval.activeZones.length > 0 ? "success" : "outline"} className="font-mono text-[10px]">
                {simEval.activeZones.length} {simEval.activeZones.length === 1 ? "ativa" : "ativas"}
              </Badge>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
              {/* Speed Gauge */}
              {(() => {
                const maxSpd = project.drivetrain?.maxSpeedMps ?? 4.2;
                const pct = Math.min(100, Math.round((simSpeedMps / Math.max(0.1, maxSpd)) * 100));
                return (
                  <div className="rounded-lg border border-[#22304a] bg-[#0f1624] p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">{tr("Velocidade atual", "Current speed")}</span>
                      <div className="flex items-center gap-2">
                        {simEval.speedFactor < 1 && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                            {tr("Freio", "Brake")}{" "}{Math.round(simEval.speedFactor * 100)}%
                          </span>
                        )}
                        <span className="font-mono text-white font-semibold">
                          {simSpeedMps.toFixed(2)} / {maxSpd.toFixed(1)} m/s
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#0b0f17] overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          simEval.speedFactor < 1 ? "bg-amber-400" : "bg-sky-400"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Active Zones & SuperStructure Trigger Reactions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    {tr("Zonas Ativas & SuperStructure", "Active Zones & SuperStructure")}
                  </span>
                  <span className="font-mono text-[10px] text-slate-300 truncate">
                    Zones/Current: {simEval.currentZone?.name ?? "NONE"}
                  </span>
                </div>
                {simEval.activeZones.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[#22304a] bg-[#0b0f17] px-3 py-2.5 text-[11px] text-slate-400">
                    {tr("Fora de qualquer zona. Clique em uma zona abaixo ou no campo para dirigir o robô até ela.", "Outside every zone. Click a zone below or on the field to drive the robot to it.")}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {simEval.activeZones.map((az) => (
                      <div
                        key={az.id}
                        className="flex items-center justify-between rounded-lg border border-[#3b6bb5]/60 bg-[#142c4f]/50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {ZONE_META[az.type].icon}
                          <span className="truncate font-mono font-semibold text-white">
                            {az.name}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-300 shrink-0">
                          {ZONE_META[az.type].label[locale]}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {(() => {
                  const activeIds = new Set(simEval.activeZones.map((z) => z.id));
                  const firedPilot = project.controls.pilotPriority.filter(
                    (p) => p.source === "zone" && p.zoneId && activeIds.has(p.zoneId),
                  );
                  const firedSuper = (project.superstructure.transitions ?? []).filter(
                    (tr) =>
                      (tr.condition === "inZone" && tr.zoneId && activeIds.has(tr.zoneId)) ||
                      (tr.condition === "outOfZone" && tr.zoneId && !activeIds.has(tr.zoneId)),
                  );
                  const firedEffects = simEval.activeZones.flatMap((z) =>
                    (z.effects ?? []).map((eff) => ({ zoneName: z.name, eff })),
                  );
                  if (firedPilot.length === 0 && firedSuper.length === 0 && firedEffects.length === 0) {
                    return null;
                  }
                  return (
                    <div className="rounded-lg border border-sky-500/40 bg-sky-950/30 p-2.5 space-y-1 text-[11px]">
                      {firedPilot.map((fp) => (
                        <div key={fp.id} className="flex items-center justify-between text-sky-200">
                          <span>{tr("Regra Piloto:", "Driver Rule:")}</span>
                          <span className="font-mono font-semibold text-white">→ {fp.request}</span>
                        </div>
                      ))}
                      {firedSuper.map((fs) => (
                        <div key={fs.id} className="flex items-center justify-between text-cyan-200">
                          <span>SuperStructure:</span>
                          <span className="font-mono font-semibold text-white">
                            {fs.fromState} → {fs.toState}
                          </span>
                        </div>
                      ))}
                      {firedEffects.map(({ zoneName, eff }) => (
                        <div key={eff.id} className="flex items-center justify-between text-emerald-200">
                          <span className="truncate">{zoneName}:</span>
                          <span className="font-mono font-semibold text-white shrink-0">
                            {eff.kind === "subsystemRequest"
                              ? eff.request
                              : eff.kind === "leds"
                                ? `LED ${eff.pattern}`
                                : eff.kind === "rumble"
                                  ? `Vibrar ${eff.controller}`
                                  : eff.key}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* 1-Click Drive to Zone */}
              {zones.length > 0 && (
                <div className="space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                    {tr("Dirigir até zona (1 clique)", "Drive to zone (1 click)")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {zones.map((z) => (
                      <button
                        key={z.id}
                        type="button"
                        onClick={() => {
                          setAutoPatrol(false);
                          const c = shapeCenter(getActiveZoneShape(z, simAlliance, fieldL, fieldW));
                          setDriveTarget(c);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[#22304a] bg-[#0f1624] px-2 py-1 font-mono text-[10px] text-slate-200 hover:border-[#60a5fa] cursor-pointer"
                      >
                        <Navigation className="h-2.5 w-2.5 text-sky-400" />
                        {z.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Live Event Log */}
              <div className="space-y-1.5 border-t border-[#22304a] pt-3">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  {tr("Eventos em Campo", "Field Events")}
                </span>
                {simLogs.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    {tr("Nenhum evento ainda. Clique em \"Testar Zonas\" acima!", "No events yet. Click \"Test Zones\" above!")}
                  </p>
                ) : (
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {simLogs.map((log) => (
                      <div
                        key={log.id}
                        className={`rounded px-2 py-1 font-mono text-[10px] ${
                          log.tone === "alert"
                            ? "bg-rose-950/60 text-rose-200"
                            : log.tone === "warn"
                              ? "bg-amber-950/50 text-amber-200"
                              : "bg-[#0b111c] text-slate-300"
                        }`}
                      >
                        {log.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="xl:col-span-4 overflow-hidden">
          <CardHeader className="border-b border-[#22304a] p-2">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0b0f17] p-1">
              {(
                [
                  {
                    id: "zones",
                    label: locale === "pt" ? "Zonas" : "Zones",
                    count: zones.length,
                  },
                  {
                    id: "presets",
                    label: tr("Modelos 2026", "2026 Templates"),
                    count: REBUILT_ZONE_PRESETS.length,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInnerTab(tab.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium cursor-pointer transition-all ${
                    innerTab === tab.id
                      ? "bg-[#142c4f] border border-[#60a5fa]/70 text-white"
                      : "border border-transparent text-slate-400 hover:text-white"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] text-[#93c5fd]">{tab.count}</span>
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className="p-4 space-y-4">
            {innerTab === "zones" && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    {locale === "pt" ? "Zonas do Projeto" : "Project Zones"}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() =>
                      createZone({
                        kind: "rectangle",
                        x1: 1.0,
                        y1: 1.0,
                        x2: 3.0,
                        y2: 3.0,
                      })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {locale === "pt" ? "Nova" : "New"}
                  </Button>
                </div>

                {zones.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#22304a] bg-[#0b0f17] p-5 text-center space-y-3">
                    <Sparkles className="h-5 w-5 text-[#60a5fa] mx-auto" />
                    <p className="text-xs leading-relaxed text-slate-300">
                      {locale === "pt"
                        ? "Sem zonas ainda. Use um modelo pronto da temporada REBUILT 2026 ou desenhe direto no campo."
                        : "No zones yet. Pick a 2026 REBUILT preset or draw directly on the field."}
                    </p>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setInnerTab("presets")}
                    >
                      {tr("Ver Modelos 2026", "View 2026 Templates")}
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* Compact Selectable Zone List */}
                    <div className="space-y-1.5 max-h-[200px] overflow-y-auto pr-0.5">
                      {zones.map((z) => {
                        const selected = z.id === activeZoneId;
                        const meta = ZONE_META[z.type];
                        return (
                          <div
                            key={z.id}
                            onClick={() => setSelectedZoneId(z.id)}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 cursor-pointer transition-colors ${
                              selected
                                ? "border-[#60a5fa] bg-[#142c4f]/70"
                                : "border-[#22304a] bg-[#0f1624] hover:border-[#3b6bb5]"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {meta.icon}
                              <div className="min-w-0">
                                <p className="truncate font-mono text-xs font-semibold text-white">
                                  {z.name}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                  {meta.label[locale]} · {formatShapeLabel(z.shape.kind, locale)} ·{" "}
                                  {formatMirrorLabel(z.mirror, locale)}
                                </p>
                              </div>
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 shrink-0"
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteZone(z.id);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                            </Button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Inline Editor for Selected Zone */}
                    {selectedZone && (() => {
                      const dimsLabel =
                        selectedZone.shape.kind === "rectangle"
                          ? `${Math.abs(selectedZone.shape.x2 - selectedZone.shape.x1).toFixed(2)} × ${Math.abs(selectedZone.shape.y2 - selectedZone.shape.y1).toFixed(2)} m`
                          : selectedZone.shape.kind === "circle"
                            ? `R = ${selectedZone.shape.radius.toFixed(2)} m`
                            : tr(`${selectedZone.shape.vertices.length} vértices`, `${selectedZone.shape.vertices.length} vertices`);
                      const strengthVal =
                        selectedZone.strength ??
                        (selectedZone.type === "suction"
                          ? 0.4
                          : selectedZone.type === "forbidden"
                            ? 0.9
                            : 0.6);
                      const speedVal = selectedZone.speedFactor ?? 0.5;

                      return (
                        <div className="space-y-3 rounded-xl border border-[#3b6bb5]/60 bg-[#111a2d] p-3.5">
                          <Field
                            path={`zones.${selectedZone.id}.name`}
                            label={locale === "pt" ? "Nome da Zona" : "Zone Name"}
                          >
                            <Input
                              value={selectedZone.name}
                              className="h-8 font-mono text-xs"
                              onChange={(e) =>
                                updateZone(selectedZone.id, (z) => ({
                                  ...z,
                                  name: toUpperSnake(e.target.value),
                                }))
                              }
                            />
                          </Field>

                          <div className="space-y-1.5">
                            <Field
                              path={`zones.${selectedZone.id}.type`}
                              label={locale === "pt" ? "O que faz no robô" : "Zone Behavior"}
                            >
                              <Select
                                className="h-8 py-0 text-xs"
                                value={selectedZone.type}
                                onChange={(e) => {
                                  const nextType = e.target.value as ZoneType;
                                  updateZone(selectedZone.id, (z) => ({
                                    ...z,
                                    type: nextType,
                                    colorHex: ZONE_META[nextType].color,
                                    strength:
                                      nextType === "suction"
                                        ? (z.strength ?? 0.4)
                                        : nextType === "magnet"
                                          ? (z.strength ?? 0.5)
                                          : nextType === "repulsion"
                                            ? (z.strength ?? 0.6)
                                            : nextType === "forbidden"
                                              ? (z.strength ?? 0.9)
                                              : undefined,
                                    speedFactor:
                                      nextType === "speedLimit" ? (z.speedFactor ?? 0.5) : undefined,
                                    magnetSide:
                                      nextType === "magnet" ? (z.magnetSide ?? "front") : undefined,
                                    magnetRangeMeters:
                                      nextType === "magnet"
                                        ? (z.magnetRangeMeters ?? 0.45)
                                        : undefined,
                                    magnetButton:
                                      nextType === "magnet" ? z.magnetButton : undefined,
                                  }));
                                }}
                              >
                                {(Object.keys(ZONE_META) as ZoneType[]).map((zt) => (
                                  <option key={zt} value={zt}>
                                    {ZONE_META[zt].label[locale]}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <p className="text-[11px] leading-snug text-slate-400">
                              {ZONE_META[selectedZone.type].hint[locale]}
                            </p>
                          </div>

                          <Field
                            path={`zones.${selectedZone.id}.mirror`}
                            label={locale === "pt" ? "Espelhar para Vermelho" : "Mirror to Red"}
                          >
                            <Select
                              className="h-8 py-0 text-xs"
                              value={selectedZone.mirror}
                              onChange={(e) =>
                                updateZone(selectedZone.id, (z) => ({
                                  ...z,
                                  mirror: e.target.value as ZoneMirror,
                                }))
                              }
                            >
                              <option value="both">
                                {locale === "pt" ? "Rotação 180° (Azul ↔ Vermelho)" : "both (180° rotation)"}
                              </option>
                              <option value="x">
                                {locale === "pt" ? "Espelho horizontal (X)" : "x (horizontal mirror)"}
                              </option>
                              <option value="y">
                                {locale === "pt" ? "Espelho vertical (Y)" : "y (vertical mirror)"}
                              </option>
                              <option value="none">
                                {locale === "pt" ? "Apenas Aliança Azul" : "none (Blue only)"}
                              </option>
                            </Select>
                          </Field>

                          {(selectedZone.type === "suction" ||
                            selectedZone.type === "magnet" ||
                            selectedZone.type === "repulsion" ||
                            selectedZone.type === "forbidden") && (
                            <Field
                              path={`zones.${selectedZone.id}.strength`}
                              label={locale === "pt" ? "Força (0.05 – 1.0)" : "Strength (0.05 – 1.0)"}
                            >
                              <div className="flex items-center gap-2.5">
                                <input
                                  type="range"
                                  min={0.05}
                                  max={1.0}
                                  step={0.05}
                                  value={strengthVal}
                                  onChange={(e) =>
                                    updateZone(selectedZone.id, (z) => ({
                                      ...z,
                                      strength: Number.parseFloat(e.target.value),
                                    }))
                                  }
                                  className="flex-1"
                                />
                                <Input
                                  type="number"
                                  step={0.05}
                                  min={0.05}
                                  max={1.0}
                                  className="h-7 py-0 w-16 font-mono text-xs"
                                  value={strengthVal}
                                  onChange={(e) => {
                                    const val = clamp(
                                      Number.parseFloat(e.target.value || "0.5") || 0.5,
                                      0.05,
                                      1.0,
                                    );
                                    updateZone(selectedZone.id, (z) => ({ ...z, strength: val }));
                                  }}
                                />
                              </div>
                            </Field>
                          )}

                          {selectedZone.type === "magnet" && (
                            <div className="space-y-2.5 rounded-lg border border-purple-500/35 bg-purple-950/20 p-2.5">
                              <Field
                                path={`zones.${selectedZone.id}.magnetSide`}
                                label={locale === "pt" ? "Borda do robô atraída" : "Robot border side"}
                              >
                                <Select
                                  className="h-8 py-0 text-xs"
                                  value={selectedZone.magnetSide ?? "front"}
                                  onChange={(e) =>
                                    updateZone(selectedZone.id, (z) => ({
                                      ...z,
                                      magnetSide: e.target.value as RobotBorderSide,
                                    }))
                                  }
                                >
                                  {MAGNET_SIDE_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt[locale]}
                                    </option>
                                  ))}
                                </Select>
                              </Field>

                              <Field
                                path={`zones.${selectedZone.id}.magnetRangeMeters`}
                                label={locale === "pt" ? "Alcance da borda (m)" : "Capture range (m)"}
                              >
                                <div className="flex items-center gap-2">
                                  <input
                                    type="range"
                                    min={0.1}
                                    max={2.0}
                                    step={0.05}
                                    value={selectedZone.magnetRangeMeters ?? 0.45}
                                    onChange={(e) =>
                                      updateZone(selectedZone.id, (z) => ({
                                        ...z,
                                        magnetRangeMeters: Number.parseFloat(e.target.value),
                                      }))
                                    }
                                    className="flex-1 accent-purple-400"
                                  />
                                  <span className="w-14 text-right font-mono text-[11px] text-purple-200">
                                    {(selectedZone.magnetRangeMeters ?? 0.45).toFixed(2)} m
                                  </span>
                                </div>
                              </Field>

                              <Field
                                path={`zones.${selectedZone.id}.magnetButton`}
                                label={locale === "pt" ? "Botão Piloto (opcional)" : "Pilot button (optional)"}
                              >
                                <Select
                                  className="h-8 py-0 text-xs font-mono"
                                  value={selectedZone.magnetButton ?? ""}
                                  onChange={(e) =>
                                    updateZone(selectedZone.id, (z) => ({
                                      ...z,
                                      magnetButton: (e.target.value || undefined) as
                                        | XboxButton
                                        | undefined,
                                    }))
                                  }
                                >
                                  <option value="">
                                    {locale === "pt"
                                      ? "(Sempre ativo ao aproximar)"
                                      : "(Always active near zone)"}
                                  </option>
                                  {MAGNET_BUTTON_OPTIONS.map((b) => (
                                    <option key={b.value} value={b.value}>
                                      Hold {b.label}
                                    </option>
                                  ))}
                                </Select>
                              </Field>
                            </div>
                          )}

                          {selectedZone.type === "speedLimit" && (
                            <Field
                              path={`zones.${selectedZone.id}.speedFactor`}
                              label={
                                locale === "pt"
                                  ? "Limite de velocidade"
                                  : "Speed Factor (0.1 – 1.0)"
                              }
                            >
                              <div className="flex items-center gap-2.5">
                                <input
                                  type="range"
                                  min={0.1}
                                  max={1.0}
                                  step={0.05}
                                  value={speedVal}
                                  onChange={(e) =>
                                    updateZone(selectedZone.id, (z) => ({
                                      ...z,
                                      speedFactor: Number.parseFloat(e.target.value),
                                    }))
                                  }
                                  className="flex-1"
                                />
                                <span className="w-9 text-right font-mono text-[11px] text-amber-300">
                                  {Math.round(speedVal * 100)}%
                                </span>
                                <Input
                                  type="number"
                                  step={0.05}
                                  min={0.1}
                                  max={1.0}
                                  className="h-7 py-0 w-16 font-mono text-xs"
                                  value={speedVal}
                                  onChange={(e) => {
                                    const val = clamp(
                                      Number.parseFloat(e.target.value || "0.5") || 0.5,
                                      0.1,
                                      1.0,
                                    );
                                    updateZone(selectedZone.id, (z) => ({ ...z, speedFactor: val }));
                                  }}
                                />
                              </div>
                            </Field>
                          )}

                          {selectedZone.type === "trigger" && (() => {
                            const motorSubs = project.subsystems.filter(isMotorSubsystem);
                            const ledSubs = project.subsystems.filter(isLedSubsystem);
                            const sensorOptions = motorSubs.flatMap((s) =>
                              (s.sensors ?? []).map((sen) => ({
                                key: `${s.id}:${sen.id}`,
                                ownerId: s.id,
                                sensorId: sen.id,
                                label: `${s.name}.${sen.name}`,
                              })),
                            );
                            const pilotActions = project.controls.pilotPriority.filter(
                              (p) => p.source === "zone" && p.zoneId === selectedZone.id,
                            );
                            const superActions = (project.superstructure.transitions ?? []).filter(
                              (tr) =>
                                (tr.condition === "inZone" || tr.condition === "outOfZone") &&
                                tr.zoneId === selectedZone.id,
                            );
                            const directEffects = selectedZone.effects ?? [];
                            const totalCount =
                              pilotActions.length + superActions.length + directEffects.length;

                            const updatePilotBinding = (
                              id: string,
                              patch: Partial<PilotPriorityBinding>,
                            ) =>
                              updateProject((prev) => ({
                                ...prev,
                                controls: {
                                  ...prev.controls,
                                  pilotPriority: prev.controls.pilotPriority.map((p) =>
                                    p.id === id ? { ...p, ...patch } : p,
                                  ),
                                },
                              }));

                            const updateDirectEffect = (
                              effId: string,
                              updater: (prev: ZoneEffect) => ZoneEffect,
                            ) =>
                              updateZone(selectedZone.id, (z) => ({
                                ...z,
                                effects: (z.effects ?? []).map((e) =>
                                  e.id === effId ? updater(e) : e,
                                ),
                              }));

                            const removeDirectEffect = (effId: string) =>
                              updateZone(selectedZone.id, (z) => ({
                                ...z,
                                effects: (z.effects ?? []).filter((e) => e.id !== effId),
                              }));

                            return (
                              <div className="space-y-2.5 rounded-lg border border-sky-500/35 bg-sky-950/15 p-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono text-[10px] uppercase tracking-wider text-sky-300 font-semibold">
                                    {tr("O que esta zona faz (", "What this zone does (")}{totalCount})
                                  </span>
                                </div>

                                <div className="flex flex-wrap gap-1">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() =>
                                      updateProject((prev) => ({
                                        ...prev,
                                        controls: {
                                          ...prev.controls,
                                          pilotPriority: [
                                            ...prev.controls.pilotPriority,
                                            {
                                              id: `pz-${Date.now().toString(36)}`,
                                              source: "zone",
                                              zoneId: selectedZone.id,
                                              zoneTrigger: "enteredZone",
                                              request: prev.superstructure.requests[0] ?? "IDLE",
                                            },
                                          ],
                                        },
                                      }))
                                    }
                                  >
                                    <Plus className="h-2.5 w-2.5 text-sky-400" />
                                    {tr("Pedido Robô", "Robot Request")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px]"
                                    disabled={project.superstructure.states.length < 2}
                                    onClick={() =>
                                      updateProject((prev) => {
                                        const from = prev.superstructure.initialState;
                                        const to =
                                          prev.superstructure.states.find((s) => s !== from) ?? from;
                                        const nextTr: SuperTransition = {
                                          id: `tr-z-${Date.now().toString(36)}`,
                                          fromState: from,
                                          toState: to,
                                          condition: "inZone",
                                          zoneId: selectedZone.id,
                                        };
                                        return {
                                          ...prev,
                                          superstructure: {
                                            ...prev.superstructure,
                                            transitions: [
                                              ...(prev.superstructure.transitions ?? []),
                                              nextTr,
                                            ],
                                          },
                                        };
                                      })
                                    }
                                  >
                                    <Plus className="h-2.5 w-2.5 text-cyan-400" />
                                    {tr("Transição", "Transition")}
                                  </Button>
                                  {motorSubs.length > 0 && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-6 px-2 text-[10px]"
                                      onClick={() => {
                                        const sub = motorSubs[0];
                                        updateZone(selectedZone.id, (z) => ({
                                          ...z,
                                          effects: [
                                            ...(z.effects ?? []),
                                            {
                                              id: `zfx-${Date.now().toString(36)}`,
                                              kind: "subsystemRequest",
                                              when: "enteredZone",
                                              subsystemId: sub.id,
                                              request: sub.fsm.requests[0] ?? sub.fsm.initialRequest,
                                            },
                                          ],
                                        }));
                                      }}
                                    >
                                      <Plus className="h-2.5 w-2.5 text-emerald-400" />
                                      {tr("Subsistema", "Subsystem")}
                                    </Button>
                                  )}
                                  {ledSubs.length > 0 && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-6 px-2 text-[10px]"
                                      onClick={() =>
                                        updateZone(selectedZone.id, (z) => ({
                                          ...z,
                                          effects: [
                                            ...(z.effects ?? []),
                                            {
                                              id: `zfx-${Date.now().toString(36)}`,
                                              kind: "leds",
                                              when: "inZone",
                                              ledSubsystemId: ledSubs[0].id,
                                              pattern: "blink",
                                              colorHex: "#38bdf8",
                                              periodSec: 0.4,
                                              priority: 20,
                                            },
                                          ],
                                        }))
                                      }
                                    >
                                      <Plus className="h-2.5 w-2.5 text-amber-300" />
                                      LEDs
                                    </Button>
                                  )}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() =>
                                      updateZone(selectedZone.id, (z) => ({
                                        ...z,
                                        effects: [
                                          ...(z.effects ?? []),
                                          {
                                            id: `zfx-${Date.now().toString(36)}`,
                                            kind: "rumble",
                                            when: "enteredZone",
                                            controller: "pilot",
                                            pattern: "lightConfirm",
                                            intensity: 0.7,
                                            seconds: 0.3,
                                            priority: 20,
                                          },
                                        ],
                                      }))
                                    }
                                  >
                                    <Plus className="h-2.5 w-2.5 text-purple-300" />
                                    {tr("Vibrar", "Rumble")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() =>
                                      updateZone(selectedZone.id, (z) => ({
                                        ...z,
                                        effects: [
                                          ...(z.effects ?? []),
                                          {
                                            id: `zfx-${Date.now().toString(36)}`,
                                            kind: "log",
                                            when: "enteredZone",
                                            key: selectedZone.name,
                                            level: "info",
                                            message: `Entrou em ${selectedZone.name}`,
                                            alertOnDriverStation: false,
                                          },
                                        ],
                                      }))
                                    }
                                  >
                                    <Plus className="h-2.5 w-2.5 text-slate-300" />
                                    Log
                                  </Button>
                                </div>

                                {totalCount === 0 ? (
                                  <p className="text-[11px] text-amber-200/90">
                                    {tr("Nenhuma ação configurada ainda. Escolha acima o que o robô deve fazer nessa área.", "No actions configured yet. Choose above what the robot should do in this area.")}
                                  </p>
                                ) : (
                                  <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                                    {pilotActions.map((pb) => {
                                      const sensorCond = pb.andConditions?.find((c) => c.kind === "sensor");
                                      const sensorKey = sensorCond
                                        ? `${sensorCond.sensorOwnerId}:${sensorCond.sensorId}`
                                        : "";
                                      return (
                                        <div
                                          key={pb.id}
                                          className="rounded border border-sky-500/40 bg-[#0b111c] p-2 space-y-1.5 text-[11px]"
                                        >
                                          <div className="flex items-center justify-between gap-1.5">
                                            <span className="font-mono text-[10px] font-semibold text-sky-300">
                                              {tr("Pedido ao Robô (Piloto)", "Robot Request (Driver)")}
                                            </span>
                                            <Button
                                              size="icon"
                                              variant="ghost"
                                              className="h-5 w-5"
                                              onClick={() =>
                                                updateProject((prev) => ({
                                                  ...prev,
                                                  controls: {
                                                    ...prev.controls,
                                                    pilotPriority: prev.controls.pilotPriority.filter(
                                                      (x) => x.id !== pb.id,
                                                    ),
                                                  },
                                                }))
                                              }
                                            >
                                              <Trash2 className="h-3 w-3 text-rose-400" />
                                            </Button>
                                          </div>
                                          <div className="grid grid-cols-2 gap-1.5">
                                            <select
                                              value={pb.zoneTrigger ?? "inZone"}
                                              onChange={(e) =>
                                                updatePilotBinding(pb.id, {
                                                  zoneTrigger: e.target.value as
                                                    | "inZone"
                                                    | "enteredZone"
                                                    | "leftZone",
                                                })
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-[11px] text-white"
                                            >
                                              <option value="enteredZone">{tr("Ao entrar", "On enter")}</option>
                                              <option value="inZone">{tr("Enquanto dentro", "While inside")}</option>
                                              <option value="leftZone">{tr("Ao sair", "On exit")}</option>
                                            </select>
                                            <select
                                              value={pb.request}
                                              onChange={(e) =>
                                                updatePilotBinding(pb.id, { request: e.target.value })
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 font-mono text-[11px] text-emerald-200"
                                            >
                                              {project.superstructure.requests.map((r) => (
                                                <option key={r} value={r}>
                                                  {r}
                                                </option>
                                              ))}
                                            </select>
                                          </div>
                                          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                                            <select
                                              value={pb.modeFilter ?? "any"}
                                              onChange={(e) =>
                                                updatePilotBinding(pb.id, {
                                                  modeFilter: e.target.value as "any" | "teleop" | "auto",
                                                })
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-slate-300"
                                            >
                                              <option value="any">{tr("Modo: Qualquer", "Mode: Any")}</option>
                                              <option value="teleop">{tr("Só no Teleop", "Teleop only")}</option>
                                              <option value="auto">{tr("Só no Autônomo", "Auto only")}</option>
                                            </select>
                                            <select
                                              value={pb.allianceFilter ?? "any"}
                                              onChange={(e) =>
                                                updatePilotBinding(pb.id, {
                                                  allianceFilter: e.target.value as
                                                    | "any"
                                                    | "Blue"
                                                    | "Red",
                                                })
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-slate-300"
                                            >
                                              <option value="any">{tr("Aliança: Ambas", "Alliance: Both")}</option>
                                              <option value="Blue">{tr("Só Azul", "Blue only")}</option>
                                              <option value="Red">{tr("Só Vermelha", "Red only")}</option>
                                            </select>
                                          </div>
                                          {sensorOptions.length > 0 && (
                                            <div className="flex items-center gap-1.5 text-[10px]">
                                              <select
                                                value={sensorKey}
                                                onChange={(e) => {
                                                  const picked = sensorOptions.find(
                                                    (o) => o.key === e.target.value,
                                                  );
                                                  const rest = (pb.andConditions ?? []).filter(
                                                    (c) => c.kind !== "sensor",
                                                  );
                                                  updatePilotBinding(pb.id, {
                                                    andConditions: picked
                                                      ? [
                                                          ...rest,
                                                          {
                                                            id: `sc-${Date.now().toString(36)}`,
                                                            kind: "sensor",
                                                            sensorOwnerId: picked.ownerId,
                                                            sensorId: picked.sensorId,
                                                            negated: sensorCond?.negated ?? false,
                                                          },
                                                        ]
                                                      : rest.length > 0
                                                        ? rest
                                                        : undefined,
                                                  });
                                                }}
                                                className="flex-1 h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-slate-300"
                                              >
                                                <option value="">{tr("Sem condição de sensor", "No sensor condition")}</option>
                                                {sensorOptions.map((o) => (
                                                  <option key={o.key} value={o.key}>
                                                    {tr("E sensor", "AND sensor")}{" "}{o.label}
                                                  </option>
                                                ))}
                                              </select>
                                              {sensorCond && (
                                                <label className="flex items-center gap-1 text-slate-300 shrink-0 cursor-pointer">
                                                  <input
                                                    type="checkbox"
                                                    checked={Boolean(sensorCond.negated)}
                                                    onChange={(e) =>
                                                      updatePilotBinding(pb.id, {
                                                        andConditions: (pb.andConditions ?? []).map(
                                                          (c) =>
                                                            c.id === sensorCond.id
                                                              ? { ...c, negated: e.target.checked }
                                                              : c,
                                                        ),
                                                      })
                                                    }
                                                  />
                                                  {tr("Sem peça", "No piece")}
                                                </label>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}

                                    {superActions.map((sa) => (
                                      <div
                                        key={sa.id}
                                        className="rounded border border-cyan-500/40 bg-[#0b111c] p-2 space-y-1.5 text-[11px]"
                                      >
                                        <div className="flex items-center justify-between gap-1.5">
                                          <span className="font-mono text-[10px] font-semibold text-cyan-300">
                                            {tr("Transição SuperStructure", "SuperStructure Transition")}
                                          </span>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-5 w-5"
                                            onClick={() =>
                                              updateProject((prev) => ({
                                                ...prev,
                                                superstructure: {
                                                  ...prev.superstructure,
                                                  transitions: (
                                                    prev.superstructure.transitions ?? []
                                                  ).filter((x) => x.id !== sa.id),
                                                },
                                              }))
                                            }
                                          >
                                            <Trash2 className="h-3 w-3 text-rose-400" />
                                          </Button>
                                        </div>
                                        <div className="grid grid-cols-3 gap-1">
                                          <select
                                            value={sa.condition}
                                            onChange={(e) =>
                                              updateProject((prev) => ({
                                                ...prev,
                                                superstructure: {
                                                  ...prev.superstructure,
                                                  transitions: (
                                                    prev.superstructure.transitions ?? []
                                                  ).map((x) =>
                                                    x.id === sa.id
                                                      ? {
                                                          ...x,
                                                          condition: e.target.value as
                                                            | "inZone"
                                                            | "outOfZone",
                                                        }
                                                      : x,
                                                  ),
                                                },
                                              }))
                                            }
                                            className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-[10px] text-white"
                                          >
                                            <option value="inZone">{tr("Dentro", "Inside")}</option>
                                            <option value="outOfZone">{tr("Fora", "Outside")}</option>
                                          </select>
                                          <select
                                            value={sa.fromState}
                                            onChange={(e) =>
                                              updateProject((prev) => ({
                                                ...prev,
                                                superstructure: {
                                                  ...prev.superstructure,
                                                  transitions: (
                                                    prev.superstructure.transitions ?? []
                                                  ).map((x) =>
                                                    x.id === sa.id
                                                      ? { ...x, fromState: e.target.value }
                                                      : x,
                                                  ),
                                                },
                                              }))
                                            }
                                            className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 font-mono text-[10px] text-slate-200"
                                          >
                                            {project.superstructure.states.map((s) => (
                                              <option key={s} value={s}>
                                                {s}
                                              </option>
                                            ))}
                                          </select>
                                          <select
                                            value={sa.toState}
                                            onChange={(e) =>
                                              updateProject((prev) => ({
                                                ...prev,
                                                superstructure: {
                                                  ...prev.superstructure,
                                                  transitions: (
                                                    prev.superstructure.transitions ?? []
                                                  ).map((x) =>
                                                    x.id === sa.id
                                                      ? { ...x, toState: e.target.value }
                                                      : x,
                                                  ),
                                                },
                                              }))
                                            }
                                            className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 font-mono text-[10px] text-cyan-200"
                                          >
                                            {project.superstructure.states.map((s) => (
                                              <option key={s} value={s}>
                                                → {s}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      </div>
                                    ))}

                                    {directEffects.map((eff) => {
                                      const effSensorKey = eff.sensorCondition
                                        ? `${eff.sensorCondition.sensorOwnerId}:${eff.sensorCondition.sensorId}`
                                        : "";
                                      return (
                                        <div
                                          key={eff.id}
                                          className="rounded border border-emerald-500/35 bg-[#0b111c] p-2 space-y-1.5 text-[11px]"
                                        >
                                          <div className="flex items-center justify-between gap-1.5">
                                            <span className="font-mono text-[10px] font-semibold text-emerald-300">
                                              {eff.kind === "subsystemRequest"
                                                ? tr("Subsistema Direto", "Direct Subsystem")
                                                : eff.kind === "leds"
                                                  ? "LEDs"
                                                  : eff.kind === "rumble"
                                                    ? tr("Vibração Controle", "Controller Rumble")
                                                    : tr("Log / Alerta", "Log / Alert")}
                                            </span>
                                            <Button
                                              size="icon"
                                              variant="ghost"
                                              className="h-5 w-5"
                                              onClick={() => removeDirectEffect(eff.id)}
                                            >
                                              <Trash2 className="h-3 w-3 text-rose-400" />
                                            </Button>
                                          </div>

                                          <div className="grid grid-cols-3 gap-1 text-[10px]">
                                            <select
                                              value={eff.when}
                                              onChange={(e) =>
                                                updateDirectEffect(eff.id, (prev) => ({
                                                  ...prev,
                                                  when: e.target.value as
                                                    | "enteredZone"
                                                    | "inZone"
                                                    | "leftZone",
                                                }))
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-white"
                                            >
                                              <option value="enteredZone">{tr("Ao entrar", "On enter")}</option>
                                              <option value="inZone">{tr("Enquanto dentro", "While inside")}</option>
                                              <option value="leftZone">{tr("Ao sair", "On exit")}</option>
                                            </select>
                                            <select
                                              value={eff.modeFilter ?? "any"}
                                              onChange={(e) =>
                                                updateDirectEffect(eff.id, (prev) => ({
                                                  ...prev,
                                                  modeFilter: e.target.value as
                                                    | "any"
                                                    | "teleop"
                                                    | "auto",
                                                }))
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-slate-300"
                                            >
                                              <option value="any">{tr("Modo: Tudo", "Mode: All")}</option>
                                              <option value="teleop">Teleop</option>
                                              <option value="auto">Auto</option>
                                            </select>
                                            <select
                                              value={eff.allianceFilter ?? "any"}
                                              onChange={(e) =>
                                                updateDirectEffect(eff.id, (prev) => ({
                                                  ...prev,
                                                  allianceFilter: e.target.value as
                                                    | "any"
                                                    | "Blue"
                                                    | "Red",
                                                }))
                                              }
                                              className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-slate-300"
                                            >
                                              <option value="any">{tr("Aliança: Ambas", "Alliance: Both")}</option>
                                              <option value="Blue">{tr("Azul", "Blue")}</option>
                                              <option value="Red">{tr("Vermelha", "Red")}</option>
                                            </select>
                                          </div>

                                          {eff.kind === "subsystemRequest" && (
                                            <div className="grid grid-cols-2 gap-1.5">
                                              <select
                                                value={eff.subsystemId}
                                                onChange={(e) => {
                                                  const targetSub = motorSubs.find(
                                                    (s) => s.id === e.target.value,
                                                  );
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "subsystemRequest"
                                                      ? {
                                                          ...prev,
                                                          subsystemId: e.target.value,
                                                          request:
                                                            targetSub?.fsm.requests[0] ??
                                                            prev.request,
                                                        }
                                                      : prev,
                                                  );
                                                }}
                                                className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 text-[11px] text-white"
                                              >
                                                {motorSubs.map((s) => (
                                                  <option key={s.id} value={s.id}>
                                                    {s.name}
                                                  </option>
                                                ))}
                                              </select>
                                              <select
                                                value={eff.request}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "subsystemRequest"
                                                      ? { ...prev, request: e.target.value }
                                                      : prev,
                                                  )
                                                }
                                                className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1.5 font-mono text-[11px] text-emerald-200"
                                              >
                                                {(
                                                  motorSubs.find((s) => s.id === eff.subsystemId)
                                                    ?.fsm.requests ?? [eff.request]
                                                ).map((r) => (
                                                  <option key={r} value={r}>
                                                    {r}
                                                  </option>
                                                ))}
                                              </select>
                                            </div>
                                          )}

                                          {eff.kind === "leds" && (
                                            <div className="flex items-center gap-1.5">
                                              <select
                                                value={eff.ledSubsystemId}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "leds"
                                                      ? { ...prev, ledSubsystemId: e.target.value }
                                                      : prev,
                                                  )
                                                }
                                                className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-[10px] text-white flex-1"
                                              >
                                                {ledSubs.map((l) => (
                                                  <option key={l.id} value={l.id}>
                                                    {l.name}
                                                  </option>
                                                ))}
                                              </select>
                                              <select
                                                value={eff.pattern}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "leds"
                                                      ? {
                                                          ...prev,
                                                          pattern: e.target.value as LedPattern,
                                                        }
                                                      : prev,
                                                  )
                                                }
                                                className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-[10px] text-slate-200"
                                              >
                                                <option value="solid">{tr("Sólido", "Solid")}</option>
                                                <option value="blink">{tr("Piscar", "Blink")}</option>
                                                <option value="breathe">{tr("Respirar", "Breathe")}</option>
                                                <option value="rainbow">{tr("Arco-íris", "Rainbow")}</option>
                                                <option value="alliance">{tr("Aliança", "Alliance")}</option>
                                              </select>
                                              <input
                                                type="color"
                                                value={eff.colorHex}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "leds"
                                                      ? { ...prev, colorHex: e.target.value }
                                                      : prev,
                                                  )
                                                }
                                                className="h-6 w-8 rounded border border-[#22304a] bg-[#0b0f17] cursor-pointer"
                                              />
                                            </div>
                                          )}

                                          {eff.kind === "rumble" && (
                                            <div className="grid grid-cols-2 gap-1.5">
                                              <select
                                                value={eff.controller}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "rumble"
                                                      ? {
                                                          ...prev,
                                                          controller: e.target.value as
                                                            | "pilot"
                                                            | "copilot"
                                                            | "both",
                                                        }
                                                      : prev,
                                                  )
                                                }
                                                className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-[10px] text-white"
                                              >
                                                <option value="pilot">{tr("Piloto", "Driver")}</option>
                                                <option value="copilot">{tr("Operador", "Operator")}</option>
                                                <option value="both">{tr("Ambos", "Both")}</option>
                                              </select>
                                              <select
                                                value={eff.pattern}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "rumble"
                                                      ? {
                                                          ...prev,
                                                          pattern: e.target.value as RumblePattern,
                                                        }
                                                      : prev,
                                                  )
                                                }
                                                className="h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-[10px] text-purple-200"
                                              >
                                                <option value="lightConfirm">{tr("Confirmação leve", "Light confirmation")}</option>
                                                <option value="pulses">{tr("Pulsos", "Pulses")}</option>
                                                <option value="continuous">{tr("Contínuo", "Continuous")}</option>
                                                <option value="heavyWarning">{tr("Aviso forte", "Strong warning")}</option>
                                              </select>
                                            </div>
                                          )}

                                          {eff.kind === "log" && (
                                            <div className="space-y-1">
                                              <Input
                                                className="h-6 px-1.5 text-[10px]"
                                                value={eff.message}
                                                placeholder={tr("Mensagem no log...", "Log message...")}
                                                onChange={(e) =>
                                                  updateDirectEffect(eff.id, (prev) =>
                                                    prev.kind === "log"
                                                      ? { ...prev, message: e.target.value || "Zona" }
                                                      : prev,
                                                  )
                                                }
                                              />
                                              <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
                                                <input
                                                  type="checkbox"
                                                  checked={eff.alertOnDriverStation}
                                                  onChange={(e) =>
                                                    updateDirectEffect(eff.id, (prev) =>
                                                      prev.kind === "log"
                                                        ? {
                                                            ...prev,
                                                            alertOnDriverStation: e.target.checked,
                                                          }
                                                        : prev,
                                                    )
                                                  }
                                                />
                                                {tr("Alertar no Driver Station", "Alert on Driver Station")}
                                              </label>
                                            </div>
                                          )}

                                          {sensorOptions.length > 0 && (
                                            <div className="flex items-center gap-1.5 text-[10px]">
                                              <select
                                                value={effSensorKey}
                                                onChange={(e) => {
                                                  const picked = sensorOptions.find(
                                                    (o) => o.key === e.target.value,
                                                  );
                                                  updateDirectEffect(eff.id, (prev) => ({
                                                    ...prev,
                                                    sensorCondition: picked
                                                      ? {
                                                          sensorOwnerId: picked.ownerId,
                                                          sensorId: picked.sensorId,
                                                          negated:
                                                            prev.sensorCondition?.negated ?? false,
                                                        }
                                                      : undefined,
                                                  }));
                                                }}
                                                className="flex-1 h-6 rounded border border-[#22304a] bg-[#0f1624] px-1 text-slate-300"
                                              >
                                                <option value="">{tr("Sem sensor E", "No AND sensor")}</option>
                                                {sensorOptions.map((o) => (
                                                  <option key={o.key} value={o.key}>
                                                    E {o.label}
                                                  </option>
                                                ))}
                                              </select>
                                              {eff.sensorCondition && (
                                                <label className="flex items-center gap-1 text-slate-300 shrink-0 cursor-pointer">
                                                  <input
                                                    type="checkbox"
                                                    checked={Boolean(eff.sensorCondition.negated)}
                                                    onChange={(e) =>
                                                      updateDirectEffect(eff.id, (prev) =>
                                                        prev.sensorCondition
                                                          ? {
                                                              ...prev,
                                                              sensorCondition: {
                                                                ...prev.sensorCondition,
                                                                negated: e.target.checked,
                                                              },
                                                            }
                                                          : prev,
                                                      )
                                                    }
                                                  />
                                                  {tr("Sem peça", "No piece")}
                                                </label>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {selectedZone.type === "forbidden" && (
                            <Field
                              path={`zones.${selectedZone.id}.alertMessage`}
                              label={locale === "pt" ? "Mensagem PersistentAlert" : "PersistentAlert Message"}
                            >
                              <Input
                                className="h-8 text-xs"
                                placeholder={`Robot entered forbidden zone ${selectedZone.name}`}
                                value={selectedZone.alertMessage ?? ""}
                                onChange={(e) =>
                                  updateZone(selectedZone.id, (z) => ({
                                    ...z,
                                    alertMessage: e.target.value,
                                  }))
                                }
                              />
                            </Field>
                          )}

                          {/* Collapsible Precise Coordinates */}
                          <div className="border-t border-[#22304a]/80 pt-2 space-y-2">
                            <button
                              type="button"
                              onClick={() => setShowCoords((v) => !v)}
                              className="flex w-full items-center justify-between text-left cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400 hover:text-slate-200">
                                {showCoords ? (
                                  <ChevronDown className="h-3 w-3" />
                                ) : (
                                  <ChevronRight className="h-3 w-3" />
                                )}
                                <SlidersHorizontal className="h-3 w-3" />
                                {locale === "pt" ? "Coordenadas precisas" : "Precise coordinates"}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {dimsLabel}
                              </span>
                            </button>

                            {showCoords && selectedZone.shape.kind === "rectangle" && (
                              <div className="grid grid-cols-2 gap-2.5 pt-1">
                                <Field path={`zones.${selectedZone.id}.shape.x1`} label="X1 (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.x1}
                                    onChange={(e) => {
                                      const x1 = Number.parseFloat(e.target.value || "0") || 0;
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "rectangle"
                                          ? { ...z, shape: { ...z.shape, x1 } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                                <Field path={`zones.${selectedZone.id}.shape.y1`} label="Y1 (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.y1}
                                    onChange={(e) => {
                                      const y1 = Number.parseFloat(e.target.value || "0") || 0;
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "rectangle"
                                          ? { ...z, shape: { ...z.shape, y1 } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                                <Field path={`zones.${selectedZone.id}.shape.x2`} label="X2 (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.x2}
                                    onChange={(e) => {
                                      const x2 = Number.parseFloat(e.target.value || "0") || 0;
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "rectangle"
                                          ? { ...z, shape: { ...z.shape, x2 } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                                <Field path={`zones.${selectedZone.id}.shape.y2`} label="Y2 (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.y2}
                                    onChange={(e) => {
                                      const y2 = Number.parseFloat(e.target.value || "0") || 0;
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "rectangle"
                                          ? { ...z, shape: { ...z.shape, y2 } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                              </div>
                            )}

                            {showCoords && selectedZone.shape.kind === "circle" && (
                              <div className="grid grid-cols-3 gap-2 pt-1">
                                <Field path={`zones.${selectedZone.id}.shape.cx`} label="CX (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.cx}
                                    onChange={(e) => {
                                      const cx = Number.parseFloat(e.target.value || "0") || 0;
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "circle"
                                          ? { ...z, shape: { ...z.shape, cx } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                                <Field path={`zones.${selectedZone.id}.shape.cy`} label="CY (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.cy}
                                    onChange={(e) => {
                                      const cy = Number.parseFloat(e.target.value || "0") || 0;
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "circle"
                                          ? { ...z, shape: { ...z.shape, cy } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                                <Field path={`zones.${selectedZone.id}.shape.radius`} label="R (m)">
                                  <Input
                                    type="number"
                                    step={0.05}
                                    min={0.05}
                                    className="h-7 py-0 font-mono text-xs"
                                    value={selectedZone.shape.radius}
                                    onChange={(e) => {
                                      const radius = Math.max(
                                        0.05,
                                        Number.parseFloat(e.target.value || "0.5") || 0.5,
                                      );
                                      updateZone(selectedZone.id, (z) =>
                                        z.shape.kind === "circle"
                                          ? { ...z, shape: { ...z.shape, radius } }
                                          : z,
                                      );
                                    }}
                                  />
                                </Field>
                              </div>
                            )}

                            {showCoords && selectedZone.shape.kind === "polygon" && (
                              <div className="space-y-2 pt-1">
                                <div className="flex items-center justify-between">
                                  <span className="font-mono text-[11px] uppercase text-slate-400">
                                    {tr("Vértices (", "Vertices (")}{selectedZone.shape.vertices.length})
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-[11px]"
                                    onClick={() =>
                                      updateZone(selectedZone.id, (z) => {
                                        if (z.shape.kind !== "polygon") return z;
                                        const last = z.shape.vertices[z.shape.vertices.length - 1] ?? {
                                          x: 1,
                                          y: 1,
                                        };
                                        return {
                                          ...z,
                                          shape: {
                                            kind: "polygon",
                                            vertices: [
                                              ...z.shape.vertices,
                                              {
                                                x: round2(clamp(last.x + 0.5, 0, fieldL)),
                                                y: round2(clamp(last.y, 0, fieldW)),
                                              },
                                            ],
                                          },
                                        };
                                      })
                                    }
                                  >
                                    <Plus className="h-3 w-3" />
                                    {tr("Vértice", "Vertex")}
                                  </Button>
                                </div>
                                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                  {selectedZone.shape.vertices.map((v, vIdx) => (
                                    <div key={vIdx} className="flex items-center gap-1.5">
                                      <span className="w-6 font-mono text-[10px] text-slate-500">
                                        P{vIdx + 1}
                                      </span>
                                      <Input
                                        type="number"
                                        step={0.05}
                                        className="h-7 py-0 font-mono text-xs"
                                        value={v.x}
                                        onChange={(e) => {
                                          const x = Number.parseFloat(e.target.value || "0") || 0;
                                          updateZone(selectedZone.id, (z) =>
                                            z.shape.kind === "polygon"
                                              ? {
                                                  ...z,
                                                  shape: {
                                                    kind: "polygon",
                                                    vertices: z.shape.vertices.map((pt, i) =>
                                                      i === vIdx ? { ...pt, x } : pt,
                                                    ),
                                                  },
                                                }
                                              : z,
                                          );
                                        }}
                                      />
                                      <Input
                                        type="number"
                                        step={0.05}
                                        className="h-7 py-0 font-mono text-xs"
                                        value={v.y}
                                        onChange={(e) => {
                                          const y = Number.parseFloat(e.target.value || "0") || 0;
                                          updateZone(selectedZone.id, (z) =>
                                            z.shape.kind === "polygon"
                                              ? {
                                                  ...z,
                                                  shape: {
                                                    kind: "polygon",
                                                    vertices: z.shape.vertices.map((pt, i) =>
                                                      i === vIdx ? { ...pt, y } : pt,
                                                    ),
                                                  },
                                                }
                                              : z,
                                          );
                                        }}
                                      />
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7 shrink-0"
                                        disabled={
                                          selectedZone.shape.kind === "polygon" &&
                                          selectedZone.shape.vertices.length <= 3
                                        }
                                        onClick={() =>
                                          updateZone(selectedZone.id, (z) =>
                                            z.shape.kind === "polygon" && z.shape.vertices.length > 3
                                              ? {
                                                  ...z,
                                                  shape: {
                                                    kind: "polygon",
                                                    vertices: z.shape.vertices.filter((_, i) => i !== vIdx),
                                                  },
                                                }
                                              : z,
                                          )
                                        }
                                      >
                                        <Trash2 className="h-3 w-3 text-rose-400" />
                                      </Button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            )}

            {innerTab === "presets" && (
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-400">
                    {locale === "pt"
                      ? "Medidas oficiais FRC 2026 REBUILT:"
                      : "Official FRC 2026 REBUILT presets:"}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px] shrink-0"
                    onClick={() => {
                      const existing = new Set(zones.map((z) => z.name.toUpperCase()));
                      const toAdd: FieldZone[] = [];
                      REBUILT_ZONE_PRESETS.forEach((preset, idx) => {
                        const created = preset.createZone(fieldL, fieldW);
                        if (!existing.has(created.name.toUpperCase())) {
                          toAdd.push({
                            ...created,
                            id: `zone-${Date.now().toString(36)}-${idx}`,
                          });
                        }
                      });
                      if (toAdd.length > 0) {
                        updateProject((prev) => ({
                          ...prev,
                          zones: [...(prev.zones ?? []), ...toAdd],
                        }));
                        setSelectedZoneId(toAdd[0].id);
                        setInnerTab("zones");
                      }
                    }}
                  >
                    <Plus className="h-3 w-3" />
                    {locale === "pt" ? "Adicionar todos" : "Add all"}
                  </Button>
                </div>
                {REBUILT_ZONE_PRESETS.map((preset) => {
                  const preview = preset.createZone(fieldL, fieldW);
                  const meta = ZONE_META[preview.type];
                  const alreadyAdded = zones.some(
                    (z) => z.name.toUpperCase() === preview.name.toUpperCase(),
                  );
                  return (
                    <div
                      key={preset.id}
                      style={{ borderLeftColor: meta.color }}
                      className="rounded-lg border border-[#22304a] border-l-[3px] bg-[#0f1624] p-2.5 space-y-1.5 hover:border-[#3b6bb5] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {meta.icon}
                          <span className="truncate text-xs font-semibold text-white">
                            {preset.title[locale]}
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant={alreadyAdded ? "secondary" : "outline"}
                          className="h-6 px-2 text-[11px] shrink-0"
                          onClick={() => addZoneObject(preset.createZone(fieldL, fieldW))}
                        >
                          {alreadyAdded ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Plus className="h-3 w-3" />
                          )}
                          {alreadyAdded
                            ? locale === "pt"
                              ? "Duplicar"
                              : "Add copy"
                            : locale === "pt"
                              ? "Adicionar"
                              : "Add"}
                        </Button>
                      </div>
                      <p className="text-[11px] leading-snug text-slate-400">
                        {preset.description[locale]}
                      </p>
                      <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                        <span className="rounded bg-[#0b0f17] px-1.5 py-0.5 border border-[#22304a]">
                          {preview.name}
                        </span>
                        <span>·</span>
                        <span>{formatShapeLabel(preview.shape.kind, locale)}</span>
                        <span>·</span>
                        <span>{formatMirrorLabel(preview.mirror, locale)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
        )}
      </div>

      {showJava && fieldZonesFile && (
        <Card className="h-[420px] flex flex-col overflow-hidden animate-fade-in">
          <CodeViewer
            filePath={fieldZonesFile.path}
            content={fieldZonesFile.content}
            className="flex-1"
          />
        </Card>
      )}
    </div>
  );
}
