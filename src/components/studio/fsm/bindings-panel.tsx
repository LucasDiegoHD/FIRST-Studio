"use client";

import React from "react";
import { ArrowRight, Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { useProject } from "@/context/project-context";
import type { MotorSubsystemConfig } from "@/lib/schema/ciprix-project";

export function BindingsPanel({ subsystem }: { subsystem: MotorSubsystemConfig }) {
  const { updateSubsystem, t, tr } = useProject();
  const stateNames = subsystem.fsm.states.map((s) => s.name);

  const patchFsm = (fn: (fsm: MotorSubsystemConfig["fsm"]) => MotorSubsystemConfig["fsm"]) => {
    updateSubsystem(subsystem.id, (prev) =>
      prev.fsm ? { ...prev, fsm: fn(prev.fsm) } : prev,
    );
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-300">{t("fsm.bindings_title")}</span>
          <Badge variant="default">{subsystem.fsm.bindings.length}</Badge>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const unbound = subsystem.fsm.requests.find(
              (r) => !subsystem.fsm.bindings.some((b) => b.request === r),
            );
            const fallbackReq = unbound ?? subsystem.fsm.requests[0] ?? "STOP";
            const fallbackState = stateNames[0] ?? subsystem.fsm.initialState;
            patchFsm((fsm) => ({
              ...fsm,
              bindings: [
                ...fsm.bindings,
                {
                  request: fallbackReq,
                  entryState: fallbackState,
                  goalState: fallbackState,
                  intermediateStates: [],
                },
              ],
            }));
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          {t("fsm.add_binding")}
        </Button>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-400">
        {tr("Conecta cada Requisição ao Estado que o mecanismo executa. Intermediários são opcionais para sequências em etapas.", "Connects each Request to the State the mechanism runs. Intermediate states are optional for multi-step sequences.")}
      </p>

      <div className="space-y-2.5">
        {subsystem.fsm.bindings.map((binding, idx) => (
          <Field
            key={`${binding.request}-${idx}`}
            path={`subsystems.${subsystem.id}.fsm.bindings.${binding.request}`}
          >
            <div className="space-y-2 rounded-lg border border-[#22304a] bg-[#0f1624] p-2.5">
              <div className="grid grid-cols-12 gap-1.5 items-end">
                <div className="col-span-4 space-y-1">
                  <span className="block font-mono text-[10px] uppercase text-slate-400">
                    {t("fsm.col_request")}
                  </span>
                  <Select
                    value={binding.request}
                    className="font-mono h-8 py-0 text-xs"
                    onChange={(e) =>
                      patchFsm((fsm) => ({
                        ...fsm,
                        bindings: fsm.bindings.map((b, i) =>
                          i === idx ? { ...b, request: e.target.value } : b,
                        ),
                      }))
                    }
                  >
                    {subsystem.fsm.requests.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="col-span-4 space-y-1">
                  <span className="flex items-center gap-1 font-mono text-[10px] uppercase text-slate-400">
                    <ArrowRight className="h-2.5 w-2.5 text-sky-400" />
                    {t("fsm.col_entry")}
                  </span>
                  <Select
                    value={binding.entryState}
                    className="font-mono h-8 py-0 text-xs"
                    onChange={(e) =>
                      patchFsm((fsm) => ({
                        ...fsm,
                        bindings: fsm.bindings.map((b, i) =>
                          i === idx ? { ...b, entryState: e.target.value } : b,
                        ),
                      }))
                    }
                  >
                    {stateNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="col-span-3 space-y-1">
                  <span className="flex items-center gap-1 font-mono text-[10px] uppercase text-slate-400">
                    <ArrowRight className="h-2.5 w-2.5 text-sky-400" />
                    {t("fsm.col_goal")}
                  </span>
                  <Select
                    value={binding.goalState}
                    className="font-mono h-8 py-0 text-xs"
                    onChange={(e) =>
                      patchFsm((fsm) => ({
                        ...fsm,
                        bindings: fsm.bindings.map((b, i) =>
                          i === idx ? { ...b, goalState: e.target.value } : b,
                        ),
                      }))
                    }
                  >
                    {stateNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="col-span-1 flex justify-end">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={subsystem.fsm.bindings.length <= 1}
                    onClick={() =>
                      patchFsm((fsm) => ({
                        ...fsm,
                        bindings: fsm.bindings.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#22304a]/70 pt-2">
                <span className="font-mono text-[10px] uppercase text-slate-400 mr-1">
                  {t("fsm.col_intermediate")}:
                </span>
                {binding.intermediateStates.length === 0 && (
                  <span className="text-[11px] text-slate-500 mr-1">{tr("opcional", "optional")}</span>
                )}
                {binding.intermediateStates.map((inter, interIdx) => (
                  <span
                    key={`${inter}-${interIdx}`}
                    className="inline-flex items-center gap-1 rounded border border-[#3b6bb5]/60 bg-[#142c4f]/60 px-2 py-0.5 font-mono text-[11px] text-slate-100"
                  >
                    {inter}
                    <button
                      type="button"
                      onClick={() =>
                        patchFsm((fsm) => ({
                          ...fsm,
                          bindings: fsm.bindings.map((b, i) =>
                            i === idx
                              ? {
                                  ...b,
                                  intermediateStates: b.intermediateStates.filter(
                                    (_, si) => si !== interIdx,
                                  ),
                                }
                              : b,
                          ),
                        }))
                      }
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <Select
                  value=""
                  className="h-7 py-0 w-32 font-mono text-[11px]"
                  onChange={(e) => {
                    const chosen = e.target.value;
                    if (!chosen) return;
                    patchFsm((fsm) => ({
                      ...fsm,
                      bindings: fsm.bindings.map((b, i) =>
                        i === idx && !b.intermediateStates.includes(chosen)
                          ? {
                              ...b,
                              intermediateStates: [...b.intermediateStates, chosen],
                            }
                          : b,
                      ),
                    }));
                  }}
                >
                  <option value="">{tr("+ estado", "+ state")}</option>
                  {stateNames
                    .filter((s) => !binding.intermediateStates.includes(s))
                    .map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                </Select>
              </div>
            </div>
          </Field>
        ))}
      </div>
    </div>
  );
}
