"use client";

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Compass, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useProject } from "@/context/project-context";
import { createDefaultDrivetrain, DRIVETRAIN_PRESETS } from "@/lib/presets/drivetrain";
import type { DrivetrainConfig, DrivetrainType } from "@/lib/schema/ciprix-project";

const BASES: { type: DrivetrainType; title: [string, string]; desc: [string, string] }[] = [
  { type: "ctre_swerve", title: ["Swerve CTRE", "CTRE Swerve"], desc: ["Módulos com Kraken/Falcon e Phoenix Tuner X", "Kraken/Falcon modules with Phoenix Tuner X"] },
  { type: "yagsl", title: ["Swerve YAGSL", "YAGSL Swerve"], desc: ["Qualquer módulo (REV, Thrifty…) via JSON", "Any module brand (REV, Thrifty…) via JSON"] },
  { type: "akit_swerve", title: ["Swerve AdvantageKit", "AdvantageKit Swerve"], desc: ["Template AdvantageKit com replay", "AdvantageKit template with replay"] },
  { type: "differential", title: ["Tank (Diferencial)", "Tank (Differential)"], desc: ["Rodas esquerda e direita", "Left and right wheel sides"] },
  { type: "mecanum", title: ["Mecanum", "Mecanum"], desc: ["Rodas mecanum com 4 motores", "Four mecanum wheels, four motors"] },
];

export function DrivetrainPickerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { updateProject, setSelectedSubsystemId, tr } = useProject();

  const choose = (build: () => DrivetrainConfig) => {
    updateProject((prev) => ({
      ...prev,
      drivetrain: build(),
      features: { ...prev.features, driveContextStub: false },
    }));
    setSelectedSubsystemId("drivetrain");
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs animate-fade-in" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[min(94vw,40rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-hover bg-panel text-slate-100 shadow-2xl">
          <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4">
            <div>
              <Dialog.Title className="flex items-center gap-2 font-headline text-base font-semibold text-white">
                <Compass className="h-4 w-4 text-sky-400" />
                {tr("Escolha a tração do seu robô", "Choose your robot's drivetrain")}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-slate-400">
                {tr("Você pode ajustar tudo depois no painel de Tração.", "You can fine-tune everything later in the Drivetrain panel.")}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={tr("Fechar", "Close")}>
                <X className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          <div className="space-y-4 overflow-y-auto p-5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BASES.map((b) => (
                <button
                  key={b.type}
                  type="button"
                  onClick={() => choose(() => createDefaultDrivetrain(b.type))}
                  className="rounded-xl border border-line-hover bg-surface p-3 text-left transition-colors hover:border-accent-bright hover:bg-elevated cursor-pointer"
                >
                  <p className="font-headline text-sm font-semibold text-white">{tr(...b.title)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{tr(...b.desc)}</p>
                </button>
              ))}
            </div>

            <div>
              <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                {tr("Ou comece de um preset pronto", "Or start from a ready preset")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DRIVETRAIN_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => choose(() => preset.apply(createDefaultDrivetrain("ctre_swerve")))}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
