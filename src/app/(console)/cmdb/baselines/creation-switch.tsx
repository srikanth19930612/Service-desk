"use client";

import { useActionState } from "react";
import { cx } from "@/components/ui";
import type { FormState } from "@/lib/form";
import { setCreationAction } from "./actions";

/** The Baseline creation switch of a configuration; `label` names it for screen readers. */
export function CreationSwitch({ id, on, label }: { id: string; on: boolean; label: string }) {
  const [state, formAction, pending] = useActionState(async (): Promise<FormState> => setCreationAction(id, !on), undefined);
  return (
    <form action={formAction} className="relative inline-flex items-center gap-2">
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={pending}
        className={cx(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60",
          on ? "border-indigo-600 bg-indigo-600" : "border-sd-input bg-slate-200",
        )}
      >
        {/* A fixed white: the theme's bg-white turns dark in dark mode and would vanish on the off track. */}
        <span aria-hidden className={cx("inline-block h-3.5 w-3.5 rounded-full bg-[#fff] shadow transition-transform", on ? "translate-x-[1.125rem]" : "translate-x-0.5")} />
      </button>
      <span className="text-xs text-sd-muted" aria-hidden>
        {on ? "On" : "Off"}
      </span>
      {state?.error ? (
        <p role="alert" className="absolute left-0 top-full z-30 mt-1 w-max max-w-xs rounded border border-sd-border bg-white px-2 py-1 text-xs text-red-600 shadow">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
