import React from "react";
import { cn } from "@/lib/utils";

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * Number fields: shows what the user is typing while the field has focus. Without it, handlers
 * that ignore an empty or out-of-range value put the old number back, so the field can never be
 * emptied before typing a new value (2 → Backspace → 7 became 27).
 */
export function useNumberDraft(props: InputProps): InputProps {
  const [draft, setDraft] = React.useState<string | null>(null);
  if (props.type !== "number" || props.value === undefined) return props;
  return {
    ...props,
    value: draft ?? props.value,
    onChange: (e) => {
      setDraft(e.target.value);
      props.onChange?.(e);
    },
    onBlur: (e) => {
      setDraft(null);
      props.onBlur?.(e);
    },
  };
}

export function Input({ className, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-md border border-line-strong bg-[#0c121f] px-3 py-1.5 text-sm text-fg placeholder:text-slate-500 transition-colors focus-visible:outline-none focus-visible:border-accent-border disabled:cursor-not-allowed disabled:opacity-45",
        className,
      )}
      {...useNumberDraft(props)}
    />
  );
}
