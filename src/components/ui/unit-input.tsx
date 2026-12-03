import React from "react";
import { cn } from "@/lib/utils";
import { useNumberDraft } from "./input";

export interface UnitInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  unit: string;
}

export function UnitInput({ unit, className, ...rest }: UnitInputProps) {
  const props = useNumberDraft(rest);
  return (
    <div
      data-unit-input=""
      className={cn(
        "flex h-9 w-full items-center rounded-md border border-line-strong bg-[#0c121f] transition-colors focus-within:border-accent-border",
        className,
      )}
    >
      <input
        className="h-full w-full min-w-0 bg-transparent px-2.5 text-sm font-mono text-fg placeholder:text-slate-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
        {...props}
      />
      <span className="shrink-0 select-none border-l border-hairline px-2 text-xs font-mono text-slate-400">
        {unit}
      </span>
    </div>
  );
}
