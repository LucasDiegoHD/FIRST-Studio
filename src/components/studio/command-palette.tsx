"use client";

import React, { useMemo } from "react";
import { Command } from "cmdk";
import {
  Code2,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  Gamepad2,
  GitBranch,
  Map as MapIcon,
  Plus,
  RotateCcw,
  Route,
  Save,
  Search,
  Settings2,
  Undo2,
} from "lucide-react";
import { useProject } from "@/context/project-context";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  onSaveJson,
  onLoadJson,
  onDownloadZip,
  onOpenProjectSettings,
}: {
  open: boolean;
  onClose: () => void;
  onSaveJson: () => void;
  onLoadJson: () => void;
  onDownloadZip: () => void;
  onOpenProjectSettings: () => void;
}) {
  const {
    project,
    generatedFiles,
    locale,
    setLocale,
    setActiveTab,
    setSelectedSubsystemId,
    setSelectedFilePath,
    addSubsystem,
    resetToSkeleton,
    resetToCompetition,
    undo,
    redo,
    t, tr,
  } = useProject();

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [
      {
        id: "nav-robot",
        group: tr("Etapas", "Steps"),
        label: t("step.robot"),
        hint: "1",
        icon: <Cpu className="h-3.5 w-3.5" />,
        run: () => setActiveTab("subsystems"),
      },
      {
        id: "nav-states",
        group: tr("Etapas", "Steps"),
        label: t("step.states"),
        hint: "2",
        icon: <GitBranch className="h-3.5 w-3.5" />,
        run: () => setActiveTab("fsm"),
      },
      {
        id: "nav-arena",
        group: tr("Etapas", "Steps"),
        label: t("step.arena"),
        hint: "3",
        icon: <MapIcon className="h-3.5 w-3.5" />,
        run: () => setActiveTab("arena"),
      },
      {
        id: "nav-controls",
        group: tr("Etapas", "Steps"),
        label: t("step.controls"),
        hint: "4",
        icon: <Gamepad2 className="h-3.5 w-3.5" />,
        run: () => setActiveTab("controls"),
      },
      {
        id: "nav-autonomous",
        group: tr("Etapas", "Steps"),
        label: t("step.autonomous"),
        hint: "5",
        icon: <Route className="h-3.5 w-3.5" />,
        run: () => setActiveTab("autonomous"),
      },
      {
        id: "nav-export",
        group: tr("Etapas", "Steps"),
        label: t("step.export"),
        hint: "6",
        icon: <Code2 className="h-3.5 w-3.5" />,
        run: () => setActiveTab("code"),
      },
      {
        id: "nav-project",
        group: tr("Etapas", "Steps"),
        label: t("tabs.project"),
        icon: <Settings2 className="h-3.5 w-3.5" />,
        run: onOpenProjectSettings,
      },
    ];

    for (const sub of project.subsystems) {
      const hwHint =
        sub.type === "leds" && sub.leds
          ? sub.leds.driver === "candle"
            ? `CANdle CAN ${sub.leds.canId ?? 30}`
            : `PWM ${sub.leds.pwmPort ?? 0}`
          : sub.motor
            ? `CAN ${sub.motor.canId}`
            : sub.type;
      list.push({
        id: `sub-hw-${sub.id}`,
        group: t("nav.subsystems"),
        label: `${sub.name} — Hardware`,
        hint: hwHint,
        icon: <Cpu className="h-3.5 w-3.5" />,
        run: () => {
          setSelectedSubsystemId(sub.id);
          setActiveTab("subsystems");
        },
      });
      if (sub.fsm) {
        list.push({
          id: `sub-fsm-${sub.id}`,
          group: t("nav.subsystems"),
          label: `${sub.name} — FSM`,
          hint: `${sub.fsm.states.length} states`,
          icon: <GitBranch className="h-3.5 w-3.5" />,
          run: () => {
            setSelectedSubsystemId(sub.id);
            setActiveTab("fsm");
          },
        });
      }
    }

    for (const file of generatedFiles) {
      const short = file.path.split("/").pop() ?? file.path;
      list.push({
        id: `file-${file.path}`,
        group: t("nav.files"),
        label: short,
        hint: file.path,
        icon: <FileCode2 className="h-3.5 w-3.5" />,
        run: () => {
          setSelectedFilePath(file.path);
          setActiveTab("code");
        },
      });
    }

    list.push(
      {
        id: "act-add-roller",
        group: tr("Ações", "Actions"),
        label: `+ ${t("subsystems.roller")}`,
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("roller");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-shooter",
        group: tr("Ações", "Actions"),
        label: "+ Shooter (Flywheel)",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("shooter");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-arm",
        group: tr("Ações", "Actions"),
        label: "+ Arm (Pivot)",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("arm");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-elevator",
        group: tr("Ações", "Actions"),
        label: "+ Elevator",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("elevator");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-climber",
        group: tr("Ações", "Actions"),
        label: "+ Climber",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("climber");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-turret",
        group: tr("Ações", "Actions"),
        label: "+ Turret (Azimuth)",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("turret");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-wrist",
        group: tr("Ações", "Actions"),
        label: "+ Wrist (SmartMotion)",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("wrist");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-indexer",
        group: tr("Ações", "Actions"),
        label: "+ Indexer (Un-Jam)",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("indexer");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-add-hood",
        group: tr("Ações", "Actions"),
        label: "+ Shooter Hood",
        icon: <Plus className="h-3.5 w-3.5" />,
        run: () => {
          addSubsystem("hood");
          setActiveTab("subsystems");
        },
      },
      {
        id: "act-preset-competition",
        group: tr("Ações", "Actions"),
        label: "Preset: Competition (Shooter + Indexer + Hood)",
        icon: <RotateCcw className="h-3.5 w-3.5" />,
        run: resetToCompetition,
      },
      {
        id: "act-zip",
        group: tr("Ações", "Actions"),
        label: t("header.download_zip"),
        icon: <Download className="h-3.5 w-3.5" />,
        run: onDownloadZip,
      },
      {
        id: "act-save",
        group: tr("Ações", "Actions"),
        label: t("header.save_json"),
        icon: <Save className="h-3.5 w-3.5" />,
        run: onSaveJson,
      },
      {
        id: "act-load",
        group: tr("Ações", "Actions"),
        label: t("header.load_json"),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        run: onLoadJson,
      },
      {
        id: "act-reset",
        group: tr("Ações", "Actions"),
        label: t("header.preset_skeleton"),
        icon: <RotateCcw className="h-3.5 w-3.5" />,
        run: resetToSkeleton,
      },
      {
        id: "act-undo",
        group: tr("Ações", "Actions"),
        label: t("header.undo"),
        hint: "Ctrl+Z",
        icon: <Undo2 className="h-3.5 w-3.5" />,
        run: undo,
      },
      {
        id: "act-redo",
        group: tr("Ações", "Actions"),
        label: t("header.redo"),
        hint: "Ctrl+Y",
        icon: <Undo2 className="h-3.5 w-3.5" />,
        run: redo,
      },
      {
        id: "act-lang",
        group: tr("Ações", "Actions"),
        label: `Idioma / Language (${locale === "pt" ? "EN" : "PT"})`,
        icon: <Settings2 className="h-3.5 w-3.5" />,
        run: () => setLocale(locale === "pt" ? "en" : "pt"),
      },
    );

    return list;
  }, [
    project.subsystems,
    generatedFiles,
    locale,
    t,
    tr,
    setActiveTab,
    setSelectedSubsystemId,
    setSelectedFilePath,
    addSubsystem,
    resetToSkeleton,
    resetToCompetition,
    undo,
    redo,
    setLocale,
    onSaveJson,
    onLoadJson,
    onDownloadZip,
    onOpenProjectSettings,
  ]);

  const execute = (item: PaletteItem) => {
    item.run();
    onClose();
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      label={t("cmd.placeholder")}
      // Substring match (cmdk's default fuzzy match is too loose for file paths)
      filter={(value, search, keywords) =>
        [value, ...(keywords ?? [])].join(" ").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
      }
      overlayClassName="fixed inset-0 z-50 bg-void/80 animate-fade-in"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-line-hover bg-surface shadow-2xl"
    >
      <div className="flex items-center gap-2.5 border-b border-hairline px-4 py-3">
        <Search className="h-4 w-4 text-slate-400" />
        <Command.Input
          placeholder={t("cmd.placeholder")}
          className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
        />
        <span className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
          ESC
        </span>
      </div>
      <Command.List className="max-h-80 overflow-y-auto py-1.5">
        <Command.Empty className="px-4 py-6 text-center text-[13px] text-slate-400">
          {t("cmd.no_results")}
        </Command.Empty>
        {items.map((item) => (
          <Command.Item
            key={item.id}
            value={item.id}
            keywords={[item.label, item.group, item.hint ?? ""]}
            onSelect={() => execute(item)}
            className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[13px] text-slate-200 transition-colors cursor-pointer data-[selected=true]:bg-accent data-[selected=true]:text-white"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-slate-400 shrink-0">{item.icon}</span>
              <span className="truncate">{item.label}</span>
              <span className="text-[11px] text-slate-400 shrink-0">{item.group}</span>
            </div>
            {item.hint && (
              <span className="truncate max-w-[180px] font-mono text-[11px] text-slate-400">
                {item.hint}
              </span>
            )}
          </Command.Item>
        ))}
      </Command.List>
    </Command.Dialog>
  );
}
