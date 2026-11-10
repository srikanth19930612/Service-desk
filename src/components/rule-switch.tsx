"use client";

// An on/off switch that saves at once (a project's Settings tab), asking first when turning it
// on also turns another setting off.
import { useActionState, type SubmitEventHandler } from "react";
import type { FormState } from "@/lib/form";
import { cx } from "./ui";

export function RuleSwitch({ action, on, label, confirm, disabled = false }: { action: () => Promise<FormState>; on: boolean; label: string; confirm?: string; disabled?: boolean }) {
  const [state, formAction, pending] = useActionState(async () => action(), undefined as FormState | undefined);
  const onSubmit: SubmitEventHandler<HTMLFormElement> = (e) => {
    if (confirm && !window.confirm(confirm)) e.preventDefault();
  };
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex shrink-0 flex-col items-end gap-1">
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled || pending}
        className={cx("relative inline-flex h-5 w-9 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-60", on ? "bg-green-600" : "bg-slate-300")}
      >
        <span aria-hidden className={cx("inline-block h-4 w-4 rounded-full bg-white shadow transition", on ? "translate-x-4" : "translate-x-0.5")} />
      </button>
      {state?.error ? (
        <p role="alert" className="max-w-xs text-right text-xs text-red-600">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
