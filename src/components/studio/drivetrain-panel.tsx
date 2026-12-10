"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Compass,
  Cpu,
  Eye,
  FileUp,
  HelpCircle,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { UnitInput } from "@/components/ui/unit-input";
import { useProject } from "@/context/project-context";
import { parseTunerConstantsJava } from "@/lib/drivetrain/tuner-parser";
import { createDefaultDrivetrain, DRIVETRAIN_PRESETS } from "@/lib/presets/drivetrain";
import {
  coerceDrivetrainHardware,
  DRIVETRAIN_COMPAT,
  isPwmMotorVendor,
  MOTOR_VENDOR_GROUPS,
  MOTOR_VENDOR_META,
  supportsAntiTipping,
  type DrivetrainConfig,
  type DrivetrainType,
  type GyroType,
  type MotorVendor,
  type XboxButton,
} from "@/lib/schema/ciprix-project";

type DrivetrainSubTab = "base" | "modules" | "assistants" | "vision";

function IntegerInput({
  value,
  min,
  max,
  onValueChange,
  className,
}: {
  value: number;
  min: number;
  max: number;
  onValueChange: (next: number) => void;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  return (
    <Input
      type="number"
      min={min}
      max={max}
      step={1}
      value={text}
      className={className}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw.trim() === "") {
          setText("");
          return;
        }
        const parsed = Number.parseInt(raw, 10);
        if (!Number.isFinite(parsed)) {
          setText(raw);
          return;
        }
        const clamped = Math.min(max, Math.max(min, parsed));
        setText(clamped !== parsed ? String(clamped) : raw);
        onValueChange(clamped);
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number.parseInt(text, 10);
        const clamped = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : value;
        onValueChange(clamped);
        setText(String(clamped));
      }}
    />
  );
}

const XBOX_BUTTON_OPTIONS: { value: XboxButton; label: string }[] = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
  { value: "x", label: "X" },
  { value: "y", label: "Y" },
  { value: "leftBumper", label: "LB" },
  { value: "rightBumper", label: "RB" },
  { value: "leftTrigger", label: "LT" },
  { value: "rightTrigger", label: "RT" },
  { value: "back", label: "Back" },
  { value: "start", label: "Start" },
  { value: "povUp", label: "D-Pad Up" },
  { value: "povDown", label: "D-Pad Down" },
  { value: "povLeft", label: "D-Pad Left" },
  { value: "povRight", label: "D-Pad Right" },
  { value: "leftStick", label: "L-Stick" },
  { value: "rightStick", label: "R-Stick" },
];

const MODULE_CORNERS: { key: "fl" | "fr" | "bl" | "br"; label: [pt: string, en: string] }[] = [
  { key: "fl", label: ["FL · Frente Esq.", "FL · Front Left"] },
  { key: "fr", label: ["FR · Frente Dir.", "FR · Front Right"] },
  { key: "bl", label: ["BL · Trás Esq.", "BL · Back Left"] },
  { key: "br", label: ["BR · Trás Dir.", "BR · Back Right"] },
];

function classifyDtPath(path?: string): DrivetrainSubTab {
  if (!path) return "base";
  if (path.startsWith("drivetrain.modules.") || path.startsWith("drivetrain.differential.")) {
    return "modules";
  }
  if (
    path.startsWith("drivetrain.assistants.") ||
    path.startsWith("drivetrain.controls.") ||
    path.startsWith("drivetrain.antiTipping.")
  ) {
    return "assistants";
  }
  if (path.startsWith("drivetrain.vision.")) {
    return "vision";
  }
  return "base";
}

export function DrivetrainPanel() {
  const { project, issues, focusRequest, updateProject, removeDrivetrain, t, tr } = useProject();
  const tunerInputRef = useRef<HTMLInputElement>(null);
  const [subTab, setSubTab] = useState<DrivetrainSubTab>("base");
  const [tunerStatus, setTunerStatus] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const dt = project.drivetrain;

  useEffect(() => {
    if (!focusRequest?.path?.startsWith("drivetrain.")) return;
    setSubTab(classifyDtPath(focusRequest.path));
  }, [focusRequest]);

  const tabErrors = useMemo(() => {
    const counts: Record<DrivetrainSubTab, number> = {
      base: 0,
      modules: 0,
      assistants: 0,
      vision: 0,
    };
    for (const issue of issues) {
      if (issue.severity !== "error") continue;
      if (issue.targetId === "drivetrain" || issue.path?.startsWith("drivetrain.")) {
        counts[classifyDtPath(issue.path)] += 1;
      }
    }
    return counts;
  }, [issues]);

  const setDrivetrain = (updater: (curr: DrivetrainConfig) => DrivetrainConfig) => {
    updateProject((prev) => {
      const current = prev.drivetrain ?? createDefaultDrivetrain("ctre_swerve");
      const next = updater(current);
      return {
        ...prev,
        drivetrain: next,
        features: {
          ...prev.features,
          driveContextStub: !next.enabled,
        },
      };
    });
  };

  const handleEnableType = (type: DrivetrainType) => {
    updateProject((prev) => ({
      ...prev,
      drivetrain: { ...createDefaultDrivetrain(type), enabled: true },
      features: { ...prev.features, driveContextStub: false },
    }));
  };

  const handleEnableWithPreset = (presetId?: string) => {
    updateProject((prev) => {
      let next = createDefaultDrivetrain("ctre_swerve");
      const preset = DRIVETRAIN_PRESETS.find((p) => p.id === presetId);
      if (preset) next = preset.apply(next);
      return {
        ...prev,
        drivetrain: { ...next, enabled: true },
        features: { ...prev.features, driveContextStub: false },
      };
    });
  };

  const handleTunerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const parsed = parseTunerConstantsJava(text);
    const modCount = Object.keys(parsed.modules).length;
    if (
      modCount === 0 &&
      parsed.pigeonId === undefined &&
      parsed.driveGearRatio === undefined &&
      parsed.maxSpeedMps === undefined
    ) {
      setTunerStatus(tr("Nenhuma constante reconhecida em TunerConstants.java.", "No constants recognized in TunerConstants.java."));
      return;
    }

    setDrivetrain((curr) => ({
      ...curr,
      enabled: true,
      type: "ctre_swerve",
      motorVendor: "talonfx",
      canBus: parsed.canBus ?? curr.canBus,
      gyro: {
        ...curr.gyro,
        type:
          parsed.pigeonId !== undefined
            ? "pigeon2"
            : curr.gyro.type === "none"
              ? "pigeon2"
              : curr.gyro.type,
        canId: parsed.pigeonId ?? curr.gyro.canId,
        canBus: parsed.canBus ?? curr.gyro.canBus,
      },
      driveGearRatio: parsed.driveGearRatio ?? curr.driveGearRatio,
      steerGearRatio: parsed.steerGearRatio ?? curr.steerGearRatio,
      wheelDiameterMeters: parsed.wheelDiameterMeters ?? curr.wheelDiameterMeters,
      maxSpeedMps: parsed.maxSpeedMps ?? curr.maxSpeedMps,
      modules: {
        fl: { ...curr.modules.fl, ...parsed.modules.fl },
        fr: { ...curr.modules.fr, ...parsed.modules.fr },
        bl: { ...curr.modules.bl, ...parsed.modules.bl },
        br: { ...curr.modules.br, ...parsed.modules.br },
      },
      tunerConstantsRaw: text,
    }));

    setTunerStatus(
      tr(`Importado: ${modCount} módulos${parsed.pigeonId !== undefined ? ` · Pigeon ${parsed.pigeonId}` : ""}${parsed.canBus ? ` · CAN "${parsed.canBus}"` : ""}`, `Imported: ${modCount} modules${parsed.pigeonId !== undefined ? ` · Pigeon ${parsed.pigeonId}` : ""}${parsed.canBus ? ` · CAN "${parsed.canBus}"` : ""}`),
    );
  };

  if (!dt || !dt.enabled) {
    return (
      <>
        <CardHeader className="border-b border-hairline pb-4">
          <div className="flex items-center gap-3">
            <Compass className="h-5 w-5 text-sky-400" />
            <CardTitle>{t("drivetrain.title")}</CardTitle>
            <Badge variant="outline">{tr("Opcional · Desativado", "Optional · Disabled")}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 py-6">
          <p className="text-xs leading-relaxed text-slate-300">
            {tr("Escolha como as rodas do seu robô se movem pela quadra para configurar direção no controle Xbox, ou deixe desativado se quiser programar apenas outros motores na bancada.", "Choose how your robot's wheels move around the field to set up Xbox driving, or leave it disabled if you only want to program other motors on the bench.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => handleEnableType("differential")}>
              <Sparkles className="h-3.5 w-3.5" />
              {tr("Tank / Diferencial (Rodas Esq. / Dir.)", "Tank / Differential (Left / Right Wheels)")}
            </Button>
            {DRIVETRAIN_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                variant="outline"
                size="sm"
                onClick={() => handleEnableWithPreset(preset.id)}
              >
                {preset.label.replace(/\s*\([^)]*\)$/, "")}
              </Button>
            ))}
            <Button variant="outline" size="sm" onClick={() => handleEnableType("mecanum")}>
              Mecanum
            </Button>
          </div>
        </CardContent>
      </>
    );
  }

  const isSwerve =
    dt.type === "ctre_swerve" || dt.type === "yagsl" || dt.type === "akit_swerve";

  const tabs: {
    id: DrivetrainSubTab;
    label: string;
    icon: React.ReactNode;
    badge?: string;
    errors: number;
  }[] = [
    {
      id: "base",
      label: tr("Base & Física", "Base & Physics"),
      icon: <Compass className="h-3.5 w-3.5" />,
      errors: tabErrors.base,
    },
    {
      id: "modules",
      label: dt.type === "differential" ? "Motores" : tr("Módulos", "Modules"),
      icon: <Cpu className="h-3.5 w-3.5" />,
      errors: tabErrors.modules,
    },
    {
      id: "assistants",
      label: tr("Assistentes", "Assists"),
      icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
      errors: tabErrors.assistants,
    },
    {
      id: "vision",
      label: tr("Visão", "Vision"),
      icon: <Eye className="h-3.5 w-3.5" />,
      badge: dt.vision.enabled ? String(dt.vision.cameras.length) : "OFF",
      errors: tabErrors.vision,
    },
  ];

  return (
    <>
      <CardHeader className="flex-row flex-nowrap items-center justify-between gap-2.5 space-y-0 border-b border-hairline py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Compass className="h-4 w-4 text-sky-400 shrink-0" />
          <CardTitle className="truncate whitespace-nowrap text-base">{t("drivetrain.title")}</CardTitle>
        </div>

        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <Field path="drivetrain.enabled" label={tr("Usar Tração", "Use Drivetrain")} layout="row">
            <Switch
              checked={dt.enabled}
              onCheckedChange={(checked) => setDrivetrain((curr) => ({ ...curr, enabled: checked }))}
            />
          </Field>
          {isSwerve && (
            <>
              <input
                ref={tunerInputRef}
                type="file"
                accept=".java,.txt"
                className="hidden"
                onChange={handleTunerUpload}
              />
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                onClick={() => tunerInputRef.current?.click()}
                title={tr("Importar IDs CAN, offsets e reduções direto do Phoenix Tuner X", "Import CAN IDs, offsets and gear ratios straight from Phoenix Tuner X")}
              >
                <FileUp className="h-3.5 w-3.5" />
                TunerConstants
              </Button>
            </>
          )}
          <Button
            size="icon"
            variant={guideOpen ? "secondary" : "ghost"}
            className="h-7 w-7"
            onClick={() => setGuideOpen((v) => !v)}
            title={tr("De onde tirar esses dados?", "Where do I get this data?")}
          >
            <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
          </Button>
          <Button
            size="icon"
            variant="destructive"
            className="h-7 w-7"
            onClick={removeDrivetrain}
            title={tr("Remover tração do robô", "Remove drivetrain from robot")}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-3.5">
        {tunerStatus && (
          <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-200">
            {tunerStatus}
          </div>
        )}

        {guideOpen && (
          <div className="rounded-xl border border-hairline bg-void px-3.5 py-2.5 text-xs text-slate-400 space-y-1">
            {isSwerve && <p>
              <strong className="text-slate-200">CTRE Swerve:</strong>{" "}{tr("gere o", "generate")}{" "}
              <span className="font-mono">TunerConstants.java</span>{" "}{tr("no Phoenix Tuner X e clique em", "in Phoenix Tuner X and click")}{" "}
              <em>TunerConstants</em>{" "}{tr("acima para preencher módulos, offsets e Pigeon ID.", "above to fill in modules, offsets and Pigeon ID.")}
            </p>}
            <p>
              <strong className="text-slate-200">{tr("Reduções:", "Gear ratios:")}</strong>{" "}{tr("SDS MK4i (tração L1 / L2 / L3 / direção) usa", "SDS MK4i (drive L1 / L2 / L3 / steer) uses")}{" "}
              <span className="font-mono">8.14 / 6.75 / 6.12 / 21.43:1</span>{" "}
              {tr("(roda", "(wheel")}{" "}<span className="font-mono">0.1016 m</span>{tr("). REV MAXSwerve 3\" usa", "). REV MAXSwerve 3\" uses")}{" "}
              <span className="font-mono">4.71:1</span> (<span className="font-mono">0.0762 m</span>).
            </p>
            <p>
              <strong className="text-slate-200">Limelight:</strong>{" "}{tr("informe na aba", "enter in the")}{" "}<em>{tr("Visão", "Vision")}</em>{" "}{tr("o mesmo hostname NetworkTables configurado em", "tab the same NetworkTables hostname configured at")}{" "}<span className="font-mono">limelight.local:5801</span>.
            </p>
          </div>
        )}

        {/* Presets recolhíveis */}
        <details className="group rounded-lg border border-hairline bg-panel">
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-slate-400 hover:text-white">
            Presets
            <span className="transition-transform group-open:rotate-180">▾</span>
          </summary>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline px-3 py-2">
            {DRIVETRAIN_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                title={preset.label}
                onClick={() => setDrivetrain((curr) => preset.apply({ ...curr, enabled: true }))}
              >
                {preset.label.replace(/\s*\([^)]*\)$/, "")}
              </Button>
            ))}
          </div>
        </details>

        {!dt.enabled ? (
          <p className="rounded-lg border border-dashed border-hairline bg-void p-4 text-center text-xs text-slate-400">
            {tr("Modo Stub ativo: apenas o marcador de", "Stub mode active: only the")}{" "}<span className="font-mono">DriveContext</span>{" "}{tr("é gerado no", "marker is generated in")}{" "}<span className="font-mono">RobotContainer</span>{tr(". Ative", ". Enable")}{" "}<em>Gerar Drive</em>{" "}
            {tr("acima ou clique em um preset.", "above or click a preset.")}
          </p>
        ) : (
          <>
            {/* 4 Sub-tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-lg border border-hairline bg-void p-1">
              {tabs.map((item) => {
                const active = subTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSubTab(item.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-all ${
                      active
                        ? "bg-accent border border-accent-border text-white shadow-sm"
                        : "border border-transparent text-slate-400 hover:bg-elevated hover:text-white"
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                    {item.errors > 0 ? (
                      <span className="rounded-full bg-rose-600 px-1.5 py-0 font-mono text-[10px] font-bold text-white">
                        {item.errors}
                      </span>
                    ) : item.badge ? (
                      <span className="rounded bg-void/80 px-1.5 py-0 font-mono text-[10px] text-slate-300">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Sub-tab 1: Base & Physics */}
            {subTab === "base" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field path="drivetrain.type" label={tr("Base / Arquitetura", "Base / Architecture")}>
                    <Select
                      className="h-8 text-xs"
                      value={dt.type}
                      onChange={(e) => {
                        const nextType = e.target.value as DrivetrainType;
                        const { adjustments } = coerceDrivetrainHardware(dt, nextType);
                        setDrivetrain((curr) => coerceDrivetrainHardware(curr, nextType).config);
                        setTunerStatus(
                          adjustments.length > 0
                            ? tr(`Compatibilidade ajustada ao trocar base: ${adjustments.join(" · ")}`, `Compatibility adjusted after changing base: ${adjustments.join(" · ")}`)
                            : null,
                        );
                      }}
                    >
                      <option value="ctre_swerve">CTRE Phoenix Swerve</option>
                      <option value="yagsl">YAGSL Swerve (JSON + Studio)</option>
                      <option value="akit_swerve">AdvantageKit Swerve</option>
                      <option value="differential">Differential / Tank</option>
                      <option value="mecanum">{tr("Mecanum 4 Rodas", "Mecanum 4 Wheels")}</option>
                    </Select>
                  </Field>

                  <Field path="drivetrain.motorVendor" label={tr("Controlador de Motor", "Motor Controller")}>
                    <Select
                      className="h-8 text-xs"
                      value={dt.motorVendor}
                      onChange={(e) => {
                        const nextVendor = e.target.value as MotorVendor;
                        const nextIsPwm = isPwmMotorVendor(nextVendor);
                        setDrivetrain((curr) => {
                          if (!nextIsPwm) {
                            return { ...curr, motorVendor: nextVendor };
                          }
                          const d = curr.differential;
                          const used = new Set<number>();
                          const clampPort = (val: number | undefined, fallbackStart: number) => {
                            if (val === undefined) return undefined;
                            if (val >= 0 && val <= 9 && !used.has(val)) {
                              used.add(val);
                              return val;
                            }
                            let candidate = fallbackStart;
                            while (used.has(candidate) && candidate < 9) candidate++;
                            used.add(candidate);
                            return candidate;
                          };
                          return {
                            ...curr,
                            motorVendor: nextVendor,
                            differential: {
                              ...d,
                              leftLeaderId: clampPort(d.leftLeaderId, 0) ?? 0,
                              rightLeaderId: clampPort(d.rightLeaderId, 1) ?? 1,
                              leftFollowerId: clampPort(d.leftFollowerId, 2),
                              rightFollowerId: clampPort(d.rightFollowerId, 3),
                            },
                          };
                        });
                      }}
                    >
                      {(() => {
                        const allowedMotors = new Set(DRIVETRAIN_COMPAT[dt.type].motors);
                        const advList = MOTOR_VENDOR_GROUPS.canClosedLoop.filter((id) =>
                          allowedMotors.has(id),
                        );
                        const basicCanList = MOTOR_VENDOR_GROUPS.canOpenLoop.filter((id) =>
                          allowedMotors.has(id),
                        );
                        const pwmList = MOTOR_VENDOR_GROUPS.pwm.filter((id) =>
                          allowedMotors.has(id),
                        );
                        return (
                          <>
                            {advList.length > 0 && (
                              <optgroup label="Advanced (MotorIO — CAN + Encoder / PID)">
                                {advList.map((id) => (
                                  <option key={id} value={id}>
                                    {MOTOR_VENDOR_META[id].label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {basicCanList.length > 0 && (
                              <optgroup label="Basic CAN (BasicMotorIO — Tank)">
                                {basicCanList.map((id) => (
                                  <option key={id} value={id}>
                                    {MOTOR_VENDOR_META[id].label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {pwmList.length > 0 && (
                              <optgroup label="Basic PWM (BasicMotorIO — roboRIO 0–9 · Tank)">
                                {pwmList.map((id) => (
                                  <option key={id} value={id}>
                                    {MOTOR_VENDOR_META[id].label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </>
                        );
                      })()}
                    </Select>
                  </Field>

                  <Field path="drivetrain.canBus" label={tr("Barramento CAN", "CAN bus")}>
                    <Input
                      value={dt.canBus}
                      placeholder={tr("rio ou canivore", "rio or canivore")}
                      className="h-8 font-mono text-xs"
                      onChange={(e) =>
                        setDrivetrain((curr) => ({ ...curr, canBus: e.target.value.trim() }))
                      }
                    />
                  </Field>

                  <Field path="drivetrain.currentLimitAmps" label={tr("Limite de Corrente", "Current Limit")}>
                    <UnitInput
                      type="number"
                      unit="A"
                      value={dt.currentLimitAmps}
                      min={10}
                      max={120}
                      step={5}
                      className="h-8 text-xs"
                      onChange={(e) => {
                        const v = Number.parseInt(e.target.value, 10);
                        if (Number.isFinite(v)) {
                          setDrivetrain((curr) => ({ ...curr, currentLimitAmps: v }));
                        }
                      }}
                    />
                  </Field>

                  <Field path="drivetrain.gyro.type" label={tr("Giroscópio", "Gyroscope")}>
                    <Select
                      className="h-8 text-xs"
                      value={dt.gyro.type}
                      onChange={(e) =>
                        setDrivetrain((curr) => ({
                          ...curr,
                          gyro: { ...curr.gyro, type: e.target.value as GyroType },
                        }))
                      }
                    >
                      {DRIVETRAIN_COMPAT[dt.type].gyros.includes("none") && (
                        <option value="none">{tr("Sem IMU (apenas encoders)", "No IMU (encoders only)")}</option>
                      )}
                      {DRIVETRAIN_COMPAT[dt.type].gyros.includes("pigeon2") && (
                        <option value="pigeon2">CTRE Pigeon 2 (CAN)</option>
                      )}
                      {DRIVETRAIN_COMPAT[dt.type].gyros.includes("navx") && (
                        <option value="navx">Studica NavX / NavX2 (MXP)</option>
                      )}
                      {DRIVETRAIN_COMPAT[dt.type].gyros.includes("adis16470") && (
                        <option value="adis16470">ADIS16470 (SPI roboRIO)</option>
                      )}
                    </Select>
                  </Field>

                  {dt.type === "ctre_swerve" && (
                    <p className="sm:col-span-2 text-[11px] text-slate-400">
                      {tr("CTRE Phoenix Swerve aceita apenas Talon FX / Talon FXS, CANcoder e giroscópio Pigeon 2.", "CTRE Phoenix Swerve only supports Talon FX / Talon FXS, CANcoder and the Pigeon 2 gyro.")}
                    </p>
                  )}

                  {dt.gyro.type === "pigeon2" && (
                    <div className="grid grid-cols-2 gap-2">
                      <Field path="drivetrain.gyro.canId" label="Pigeon ID">
                        <IntegerInput
                          value={dt.gyro.canId}
                          min={0}
                          max={62}
                          className="h-8 font-mono text-xs"
                          onValueChange={(v) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              gyro: { ...curr.gyro, canId: v },
                            }))
                          }
                        />
                      </Field>
                      <Field path="drivetrain.gyro.canBus" label="Pigeon Bus">
                        <Input
                          value={dt.gyro.canBus}
                          placeholder="canivore"
                          className="h-8 font-mono text-xs"
                          onChange={(e) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              gyro: { ...curr.gyro, canBus: e.target.value.trim() },
                            }))
                          }
                        />
                      </Field>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-hairline bg-panel p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      {tr("Cinemática & Limites Físicos", "Kinematics & Physical Limits")}
                    </p>
                    <Field
                      path="drivetrain.fieldOrientedDefault"
                      label="Field-Oriented"
                      layout="row"
                    >
                      <Switch
                        checked={dt.fieldOrientedDefault}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({ ...curr, fieldOrientedDefault: checked }))
                        }
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <Field path="drivetrain.maxSpeedMps" label={tr("Vel. Máx", "Max Speed")}>
                      <UnitInput
                        type="number"
                        unit="m/s"
                        value={dt.maxSpeedMps}
                        min={0.5}
                        max={10}
                        step={0.1}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, maxSpeedMps: v }));
                          }
                        }}
                      />
                    </Field>
                    <Field path="drivetrain.maxAngularSpeedRadPerSec" label={tr("Giro Máx", "Max Turn")}>
                      <UnitInput
                        type="number"
                        unit="rad/s"
                        value={dt.maxAngularSpeedRadPerSec}
                        min={1}
                        max={25}
                        step={0.5}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, maxAngularSpeedRadPerSec: v }));
                          }
                        }}
                      />
                    </Field>
                    <Field path="drivetrain.wheelDiameterMeters" label={tr("Diâm. Roda", "Wheel Diam.")}>
                      <UnitInput
                        type="number"
                        unit="m"
                        value={dt.wheelDiameterMeters}
                        min={0.05}
                        max={0.3}
                        step={0.005}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, wheelDiameterMeters: v }));
                          }
                        }}
                      />
                    </Field>
                    <Field path="drivetrain.driveGearRatio" label={tr("Redução Tração", "Drive Ratio")}>
                      <UnitInput
                        type="number"
                        unit=":1"
                        value={dt.driveGearRatio}
                        min={1}
                        max={40}
                        step={0.05}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, driveGearRatio: v }));
                          }
                        }}
                      />
                    </Field>
                    {isSwerve && (
                      <Field path="drivetrain.steerGearRatio" label={tr("Redução Direção", "Steer Ratio")}>
                        <UnitInput
                          type="number"
                          unit=":1"
                          value={dt.steerGearRatio}
                          min={1}
                          max={60}
                          step={0.1}
                          className="h-8 text-xs"
                          onChange={(e) => {
                            const v = Number.parseFloat(e.target.value);
                            if (Number.isFinite(v)) {
                              setDrivetrain((curr) => ({ ...curr, steerGearRatio: v }));
                            }
                          }}
                        />
                      </Field>
                    )}
                    <Field path="drivetrain.trackWidthMeters" label="Track Width">
                      <UnitInput
                        type="number"
                        unit="m"
                        value={dt.trackWidthMeters}
                        min={0.2}
                        max={1.5}
                        step={0.01}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, trackWidthMeters: v }));
                          }
                        }}
                      />
                    </Field>
                    <Field path="drivetrain.wheelBaseMeters" label={tr("Entre-Eixos", "Wheelbase")}>
                      <UnitInput
                        type="number"
                        unit="m"
                        value={dt.wheelBaseMeters}
                        min={0.2}
                        max={1.5}
                        step={0.01}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, wheelBaseMeters: v }));
                          }
                        }}
                      />
                    </Field>
                    <Field path="drivetrain.maxLinearAccelMps2" label={tr("Acel. Linear", "Linear Accel.")}>
                      <UnitInput
                        type="number"
                        unit="m/s²"
                        value={dt.maxLinearAccelMps2}
                        min={1}
                        max={40}
                        step={0.5}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, maxLinearAccelMps2: v }));
                          }
                        }}
                      />
                    </Field>
                    <Field path="drivetrain.maxAngularAccelRadPerSec2" label={tr("Acel. Angular", "Angular Accel.")}>
                      <UnitInput
                        type="number"
                        unit="rad/s²"
                        value={dt.maxAngularAccelRadPerSec2}
                        min={1}
                        max={80}
                        step={1}
                        className="h-8 text-xs"
                        onChange={(e) => {
                          const v = Number.parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            setDrivetrain((curr) => ({ ...curr, maxAngularAccelRadPerSec2: v }));
                          }
                        }}
                      />
                    </Field>
                  </div>
                </div>
              </div>
            )}

            {/* Sub-tab 2: Modules / Tank Motors */}
            {subTab === "modules" &&
              (dt.type === "differential" ? (() => {
                const diffIsPwm = isPwmMotorVendor(dt.motorVendor);
                const diffMax = diffIsPwm ? 9 : 62;
                return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-hairline bg-panel p-3.5 space-y-3">
                    <p className="font-mono text-xs font-semibold text-accent-fg">
                      {tr("Lado Esquerdo", "Left Side")}{" "}{diffIsPwm ? "(PWM 0–9)" : "(CAN ID)"}
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <Field path="drivetrain.differential.leftLeaderId" label={tr("Líder", "Leader")}>
                        <IntegerInput
                          value={dt.differential.leftLeaderId}
                          min={0}
                          max={diffMax}
                          className="h-8 font-mono text-xs"
                          onValueChange={(v) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              differential: {
                                ...curr.differential,
                                leftLeaderId: v,
                              },
                            }))
                          }
                        />
                      </Field>
                      <Field path="drivetrain.differential.leftFollowerId" label="Follower">
                        <Input
                          type="number"
                          min={0}
                          max={diffMax}
                          placeholder={tr("Opc.", "Opt.")}
                          value={dt.differential.leftFollowerId ?? ""}
                          className="h-8 font-mono text-xs"
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            setDrivetrain((curr) => ({
                              ...curr,
                              differential: {
                                ...curr.differential,
                                leftFollowerId: raw
                                  ? Math.min(diffMax, Math.max(0, Number.parseInt(raw, 10) || 0))
                                  : undefined,
                              },
                            }));
                          }}
                        />
                      </Field>
                    </div>
                    <Field
                      path="drivetrain.differential.leftInverted"
                      label={tr("Inverter Esquerda", "Invert Left")}
                      layout="row"
                    >
                      <Switch
                        checked={dt.differential.leftInverted}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            differential: { ...curr.differential, leftInverted: checked },
                          }))
                        }
                      />
                    </Field>
                  </div>

                  <div className="rounded-xl border border-hairline bg-panel p-3.5 space-y-3">
                    <p className="font-mono text-xs font-semibold text-accent-fg">
                      {tr("Lado Direito", "Right Side")}{" "}{diffIsPwm ? "(PWM 0–9)" : "(CAN ID)"}
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <Field path="drivetrain.differential.rightLeaderId" label={tr("Líder", "Leader")}>
                        <IntegerInput
                          value={dt.differential.rightLeaderId}
                          min={0}
                          max={diffMax}
                          className="h-8 font-mono text-xs"
                          onValueChange={(v) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              differential: {
                                ...curr.differential,
                                rightLeaderId: v,
                              },
                            }))
                          }
                        />
                      </Field>
                      <Field path="drivetrain.differential.rightFollowerId" label="Follower">
                        <Input
                          type="number"
                          min={0}
                          max={diffMax}
                          placeholder={tr("Opc.", "Opt.")}
                          value={dt.differential.rightFollowerId ?? ""}
                          className="h-8 font-mono text-xs"
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            setDrivetrain((curr) => ({
                              ...curr,
                              differential: {
                                ...curr.differential,
                                rightFollowerId: raw
                                  ? Math.min(diffMax, Math.max(0, Number.parseInt(raw, 10) || 0))
                                  : undefined,
                              },
                            }));
                          }}
                        />
                      </Field>
                    </div>
                    <Field
                      path="drivetrain.differential.rightInverted"
                      label={tr("Inverter Direita", "Invert Right")}
                      layout="row"
                    >
                      <Switch
                        checked={dt.differential.rightInverted}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            differential: { ...curr.differential, rightInverted: checked },
                          }))
                        }
                      />
                    </Field>
                  </div>
                </div>
                );
              })() : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-center">
                    <span className="rounded-full border border-hairline bg-void px-3 py-0.5 font-mono text-[10px] uppercase tracking-wider text-sky-400">
                      {tr("↑ Frente do Robô", "↑ Robot Front")}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {MODULE_CORNERS.map(({ key, label }) => {
                      const mod = dt.modules[key];
                      return (
                        <div
                          key={key}
                          className="rounded-lg border border-line-strong bg-panel p-3 space-y-2"
                        >
                          <p className="font-mono text-xs font-semibold text-accent-fg">{tr(...label)}</p>
                          <div className="grid grid-cols-3 gap-2">
                            <Field path={`drivetrain.modules.${key}.driveCanId`} label="Drive">
                              <Input
                                type="number"
                                min={0}
                                max={62}
                                value={mod.driveCanId}
                                className="h-7 font-mono text-xs"
                                onChange={(e) =>
                                  setDrivetrain((curr) => ({
                                    ...curr,
                                    modules: {
                                      ...curr.modules,
                                      [key]: {
                                        ...curr.modules[key],
                                        driveCanId: Number.parseInt(e.target.value, 10) || 0,
                                      },
                                    },
                                  }))
                                }
                              />
                            </Field>
                            {isSwerve && (
                              <>
                                <Field path={`drivetrain.modules.${key}.steerCanId`} label="Steer">
                                  <Input
                                    type="number"
                                    min={0}
                                    max={62}
                                    value={mod.steerCanId}
                                    className="h-7 font-mono text-xs"
                                    onChange={(e) =>
                                      setDrivetrain((curr) => ({
                                        ...curr,
                                        modules: {
                                          ...curr.modules,
                                          [key]: {
                                            ...curr.modules[key],
                                            steerCanId: Number.parseInt(e.target.value, 10) || 0,
                                          },
                                        },
                                      }))
                                    }
                                  />
                                </Field>
                                <Field
                                  path={`drivetrain.modules.${key}.encoderCanId`}
                                  label="Encoder"
                                >
                                  <Input
                                    type="number"
                                    min={0}
                                    max={62}
                                    value={mod.encoderCanId}
                                    className="h-7 font-mono text-xs"
                                    onChange={(e) =>
                                      setDrivetrain((curr) => ({
                                        ...curr,
                                        modules: {
                                          ...curr.modules,
                                          [key]: {
                                            ...curr.modules[key],
                                            encoderCanId: Number.parseInt(e.target.value, 10) || 0,
                                          },
                                        },
                                      }))
                                    }
                                  />
                                </Field>
                              </>
                            )}
                          </div>
                          {isSwerve && (
                            <div className="grid grid-cols-3 gap-2 items-end">
                              <Field
                                path={`drivetrain.modules.${key}.encoderOffsetRot`}
                                label="Offset"
                              >
                                <Input
                                  type="number"
                                  step="0.0001"
                                  min={-1}
                                  max={1}
                                  value={mod.encoderOffsetRot}
                                  className="h-7 font-mono text-xs"
                                  onChange={(e) =>
                                    setDrivetrain((curr) => ({
                                      ...curr,
                                      modules: {
                                        ...curr.modules,
                                        [key]: {
                                          ...curr.modules[key],
                                          encoderOffsetRot: Number.parseFloat(e.target.value) || 0,
                                        },
                                      },
                                    }))
                                  }
                                />
                              </Field>
                              <Field
                                path={`drivetrain.modules.${key}.driveInverted`}
                                label="Inv.D"
                                layout="row"
                              >
                                <Switch
                                  checked={mod.driveInverted}
                                  onCheckedChange={(checked) =>
                                    setDrivetrain((curr) => ({
                                      ...curr,
                                      modules: {
                                        ...curr.modules,
                                        [key]: { ...curr.modules[key], driveInverted: checked },
                                      },
                                    }))
                                  }
                                />
                              </Field>
                              <Field
                                path={`drivetrain.modules.${key}.steerInverted`}
                                label="Inv.S"
                                layout="row"
                              >
                                <Switch
                                  checked={mod.steerInverted}
                                  onCheckedChange={(checked) =>
                                    setDrivetrain((curr) => ({
                                      ...curr,
                                      modules: {
                                        ...curr.modules,
                                        [key]: { ...curr.modules[key], steerInverted: checked },
                                      },
                                    }))
                                  }
                                />
                              </Field>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

            {/* Sub-tab 3: Assistants & Pilot Buttons */}
            {subTab === "assistants" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-hairline bg-panel p-3.5 space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-fg">
                    {tr("Assistentes Ciprix (org.ciprix.util.drivetrain)", "Ciprix Assists (org.ciprix.util.drivetrain)")}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field
                      path="drivetrain.assistants.throttleMap"
                      label="ThrottleMapModifier"
                      layout="row"
                    >
                      <Switch
                        checked={dt.assistants.throttleMap}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            assistants: { ...curr.assistants, throttleMap: checked },
                          }))
                        }
                      />
                    </Field>
                    <Field
                      path="drivetrain.assistants.accelerationLimits"
                      label="DriveAccelerationLimits"
                      layout="row"
                    >
                      <Switch
                        checked={dt.assistants.accelerationLimits}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            assistants: { ...curr.assistants, accelerationLimits: checked },
                          }))
                        }
                      />
                    </Field>
                    <Field
                      path="drivetrain.assistants.pidRotation"
                      label="PIDRotation"
                      layout="row"
                    >
                      <Switch
                        checked={dt.assistants.pidRotation}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            assistants: { ...curr.assistants, pidRotation: checked },
                          }))
                        }
                      />
                    </Field>
                    <Field
                      path="drivetrain.assistants.headingStickRotation"
                      label="HeadingStickRotation"
                      layout="row"
                    >
                      <Switch
                        checked={dt.assistants.headingStickRotation}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            assistants: { ...curr.assistants, headingStickRotation: checked },
                          }))
                        }
                      />
                    </Field>
                  </div>

                  {(dt.assistants.pidRotation || dt.assistants.headingStickRotation) && (
                    <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-hairline">
                      <Field path="drivetrain.assistants.rotKp" label="Rot kP">
                        <Input
                          type="number"
                          step="0.1"
                          value={dt.assistants.rotKp}
                          className="h-8 font-mono text-xs"
                          onChange={(e) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              assistants: {
                                ...curr.assistants,
                                rotKp: Number.parseFloat(e.target.value) || 0,
                              },
                            }))
                          }
                        />
                      </Field>
                      <Field path="drivetrain.assistants.rotKi" label="Rot kI">
                        <Input
                          type="number"
                          step="0.01"
                          value={dt.assistants.rotKi}
                          className="h-8 font-mono text-xs"
                          onChange={(e) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              assistants: {
                                ...curr.assistants,
                                rotKi: Number.parseFloat(e.target.value) || 0,
                              },
                            }))
                          }
                        />
                      </Field>
                      <Field path="drivetrain.assistants.rotKd" label="Rot kD">
                        <Input
                          type="number"
                          step="0.01"
                          value={dt.assistants.rotKd}
                          className="h-8 font-mono text-xs"
                          onChange={(e) =>
                            setDrivetrain((curr) => ({
                              ...curr,
                              assistants: {
                                ...curr.assistants,
                                rotKd: Number.parseFloat(e.target.value) || 0,
                              },
                            }))
                          }
                        />
                      </Field>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field
                    path="drivetrain.controls.resetGyroButton"
                    label={tr("Botão Piloto: Zerar Gyro", "Driver Button: Zero Gyro")}
                  >
                    <Select
                      className="h-8 text-xs font-mono"
                      value={dt.controls.resetGyroButton ?? ""}
                      onChange={(e) =>
                        setDrivetrain((curr) => ({
                          ...curr,
                          controls: {
                            ...curr.controls,
                            resetGyroButton: (e.target.value || undefined) as
                              | XboxButton
                              | undefined,
                          },
                        }))
                      }
                    >
                      <option value="">{tr("(Nenhum)", "(None)")}</option>
                      {XBOX_BUTTON_OPTIONS.map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    path="drivetrain.controls.toggleFieldOrientedButton"
                    label={tr("Botão Piloto: Field/Robot", "Driver Button: Field/Robot")}
                  >
                    <Select
                      className="h-8 text-xs font-mono"
                      value={dt.controls.toggleFieldOrientedButton ?? ""}
                      onChange={(e) =>
                        setDrivetrain((curr) => ({
                          ...curr,
                          controls: {
                            ...curr.controls,
                            toggleFieldOrientedButton: (e.target.value || undefined) as
                              | XboxButton
                              | undefined,
                          },
                        }))
                      }
                    >
                      <option value="">{tr("(Nenhum)", "(None)")}</option>
                      {XBOX_BUTTON_OPTIONS.map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>

                {/* Anti-Tipping Mode + First-Test Safety Recommendation */}
                {supportsAntiTipping(dt) && (
                <div className="rounded-xl border border-hairline bg-panel p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-amber-400" />
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                        Anti-Tipping Ciprix (org.ciprix.util.security.antitipping)
                      </p>
                    </div>
                    <Field path="drivetrain.antiTipping.enabled" label={tr("Ativar", "Enable")} layout="row">
                      <Switch
                        checked={Boolean(dt.antiTipping?.enabled)}
                        onCheckedChange={(checked) =>
                          setDrivetrain((curr) => ({
                            ...curr,
                            antiTipping: {
                              mode: curr.antiTipping?.mode ?? "accel",
                              tippingThresholdDeg: curr.antiTipping?.tippingThresholdDeg ?? 10.0,
                              maxCorrectionSpeedMps: curr.antiTipping?.maxCorrectionSpeedMps ?? 2.0,
                              kP: curr.antiTipping?.kP ?? 0.2,
                              comHeightMeters: curr.antiTipping?.comHeightMeters ?? 0.25,
                              dynamicAccelLimits: curr.antiTipping?.dynamicAccelLimits ?? true,
                              enabled: checked,
                            },
                          }))
                        }
                      />
                    </Field>
                  </div>

                  <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/45 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
                    <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 leading-relaxed">
                      <p className="font-semibold text-amber-100">
                        {tr("Recomendação: programe e teste o robô primeiro!", "Recommendation: program and test the robot first!")}
                      </p>
                      <p className="text-[11px] text-amber-200/90">
                        {tr("Deixe o Anti-Tipping", "Keep Anti-Tipping")}{" "}<strong>{tr("desativado", "disabled")}</strong>{" "}{tr("enquanto calibra módulos, reduções, PIDs e valida a direção normal em quadra. Confira no AdvantageScope se o Pitch/Roll do IMU apontam para o lado correto e só ative depois que o robô já estiver estável.", "while you calibrate modules, gear ratios and PIDs and validate normal driving on the field. Check in AdvantageScope that the IMU Pitch/Roll point the right way, and only enable it once the robot is stable.")}
                      </p>
                    </div>
                  </div>

                  {dt.antiTipping?.enabled && (() => {
                    const at = dt.antiTipping;
                    const patchAt = (
                      patch: Partial<NonNullable<DrivetrainConfig["antiTipping"]>>,
                    ) =>
                      setDrivetrain((curr) => ({
                        ...curr,
                        antiTipping: {
                          enabled: curr.antiTipping?.enabled ?? true,
                          mode: curr.antiTipping?.mode ?? "accel",
                          tippingThresholdDeg: curr.antiTipping?.tippingThresholdDeg ?? 10.0,
                          maxCorrectionSpeedMps: curr.antiTipping?.maxCorrectionSpeedMps ?? 2.0,
                          kP: curr.antiTipping?.kP ?? 0.2,
                          comHeightMeters: curr.antiTipping?.comHeightMeters ?? 0.25,
                          dynamicAccelLimits: curr.antiTipping?.dynamicAccelLimits ?? true,
                          ...patch,
                        },
                      }));

                    return (
                      <div className="space-y-3 pt-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <Field path="drivetrain.antiTipping.mode" label={tr("Algoritmo Ciprix", "Ciprix Algorithm")}>
                            <Select
                              className="h-8 text-xs font-mono"
                              value={at.mode}
                              onChange={(e) =>
                                patchAt({ mode: e.target.value as "accel" | "simple" })
                              }
                            >
                              <option value="accel">{tr("AntiTippingAccel (Preventivo + IMU Accel)", "AntiTippingAccel (Preventive + IMU Accel)")}</option>
                              <option value="simple">{tr("AntiTipping (Proporcional Simples)", "AntiTipping (Simple Proportional)")}</option>
                            </Select>
                          </Field>
                          <Field
                            path="drivetrain.antiTipping.tippingThresholdDeg"
                            label={tr("Limiar de inclinação (°)", "Tilt threshold (°)")}
                          >
                            <Input
                              type="number"
                              step="0.5"
                              min={3}
                              max={35}
                              className="h-8 font-mono text-xs"
                              value={at.tippingThresholdDeg}
                              onChange={(e) =>
                                patchAt({
                                  tippingThresholdDeg: Number.parseFloat(e.target.value) || 10,
                                })
                              }
                            />
                          </Field>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <Field
                            path="drivetrain.antiTipping.maxCorrectionSpeedMps"
                            label={tr("Vel. Corr. (m/s)", "Corr. Speed (m/s)")}
                          >
                            <Input
                              type="number"
                              step="0.1"
                              min={0.2}
                              max={6}
                              className="h-8 font-mono text-xs"
                              value={at.maxCorrectionSpeedMps}
                              onChange={(e) =>
                                patchAt({
                                  maxCorrectionSpeedMps: Number.parseFloat(e.target.value) || 2.0,
                                })
                              }
                            />
                          </Field>
                          <Field path="drivetrain.antiTipping.kP" label={tr("Ganho kP", "kP Gain")}>
                            <Input
                              type="number"
                              step="0.02"
                              min={0.02}
                              max={2}
                              className="h-8 font-mono text-xs"
                              value={at.kP}
                              onChange={(e) =>
                                patchAt({ kP: Number.parseFloat(e.target.value) || 0.2 })
                              }
                            />
                          </Field>
                          {at.mode === "accel" && (
                            <>
                              <Field
                                path="drivetrain.antiTipping.comHeightMeters"
                                label={tr("Altura CG (m)", "CG Height (m)")}
                              >
                                <Input
                                  type="number"
                                  step="0.05"
                                  min={0.05}
                                  max={1.5}
                                  className="h-8 font-mono text-xs"
                                  value={at.comHeightMeters}
                                  onChange={(e) =>
                                    patchAt({
                                      comHeightMeters: Number.parseFloat(e.target.value) || 0.25,
                                    })
                                  }
                                />
                              </Field>
                              <Field
                                path="drivetrain.antiTipping.dynamicAccelLimits"
                                label={tr("Limitar Acel.", "Limit Accel.")}
                                layout="row"
                              >
                                <Switch
                                  checked={at.dynamicAccelLimits}
                                  onCheckedChange={(checked) =>
                                    patchAt({ dynamicAccelLimits: checked })
                                  }
                                />
                              </Field>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
                )}
              </div>
            )}

            {/* Sub-tab 4: AprilTag Vision */}
            {subTab === "vision" && (
              <div className="rounded-xl border border-hairline bg-panel p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-emerald-400" />
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                      {tr("Visão AprilTag (Limelight · k2026RebuiltWelded)", "AprilTag Vision (Limelight · k2026RebuiltWelded)")}
                    </p>
                  </div>
                  <Field path="drivetrain.vision.enabled" label={tr("Ativar", "Enable")} layout="row">
                    <Switch
                      checked={dt.vision.enabled}
                      onCheckedChange={(checked) =>
                        setDrivetrain((curr) => ({
                          ...curr,
                          vision: { ...curr.vision, enabled: checked },
                        }))
                      }
                    />
                  </Field>
                </div>

                {!dt.vision.enabled ? (
                  <p className="rounded-lg border border-dashed border-hairline bg-void p-4 text-center text-xs text-slate-400">
                    {tr("Ative acima para adicionar câmeras Limelight com fusão automática de pose via", "Enable above to add Limelight cameras with automatic pose fusion via")}{" "}
                    <span className="font-mono">AprilTagVision</span>.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {dt.vision.cameras.map((cam, idx) => (
                      <div
                        key={cam.id}
                        className="grid grid-cols-12 gap-2 items-end rounded-lg border border-line-strong bg-void p-2.5"
                      >
                        <div className="col-span-4">
                          <Field path={`drivetrain.vision.cameras.${cam.id}.name`} label={tr("Nome", "Name")}>
                            <Input
                              value={cam.name}
                              className="h-8 text-xs font-mono"
                              onChange={(e) =>
                                setDrivetrain((curr) => ({
                                  ...curr,
                                  vision: {
                                    ...curr.vision,
                                    cameras: curr.vision.cameras.map((c, i) =>
                                      i === idx ? { ...c, name: e.target.value } : c,
                                    ),
                                  },
                                }))
                              }
                            />
                          </Field>
                        </div>
                        <div className="col-span-5">
                          <Field
                            path={`drivetrain.vision.cameras.${cam.id}.ntName`}
                            label="Limelight Host"
                          >
                            <Input
                              value={cam.ntName}
                              className="h-8 text-xs font-mono"
                              onChange={(e) =>
                                setDrivetrain((curr) => ({
                                  ...curr,
                                  vision: {
                                    ...curr.vision,
                                    cameras: curr.vision.cameras.map((c, i) =>
                                      i === idx ? { ...c, ntName: e.target.value.trim() } : c,
                                    ),
                                  },
                                }))
                              }
                            />
                          </Field>
                        </div>
                        <div className="col-span-2">
                          <Field
                            path={`drivetrain.vision.cameras.${cam.id}.stdDevFactor`}
                            label={tr("Peso", "Weight")}
                          >
                            <Input
                              type="number"
                              step="0.1"
                              min={0.1}
                              max={10}
                              value={cam.stdDevFactor}
                              className="h-8 text-xs font-mono"
                              onChange={(e) =>
                                setDrivetrain((curr) => ({
                                  ...curr,
                                  vision: {
                                    ...curr.vision,
                                    cameras: curr.vision.cameras.map((c, i) =>
                                      i === idx
                                        ? {
                                            ...c,
                                            stdDevFactor: Number.parseFloat(e.target.value) || 1.0,
                                          }
                                        : c,
                                    ),
                                  },
                                }))
                              }
                            />
                          </Field>
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            onClick={() =>
                              setDrivetrain((curr) => ({
                                ...curr,
                                vision: {
                                  ...curr.vision,
                                  cameras: curr.vision.cameras.filter((c) => c.id !== cam.id),
                                },
                              }))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                          </Button>
                        </div>
                      </div>
                    ))}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setDrivetrain((curr) => ({
                          ...curr,
                          vision: {
                            ...curr.vision,
                            cameras: [
                              ...curr.vision.cameras,
                              {
                                id: `cam-${Date.now().toString(36)}`,
                                name: `Cam${curr.vision.cameras.length + 1}`,
                                ntName: `limelight-${curr.vision.cameras.length + 1}`,
                                stdDevFactor: 1.0,
                              },
                            ],
                          },
                        }))
                      }
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <Plus className="h-3.5 w-3.5" />
                      {tr("Adicionar Limelight", "Add Limelight")}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </>
  );
}
