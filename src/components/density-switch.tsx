"use client";

import { useActionState } from "react";
import { saveListDensityAction } from "@/app/(console)/list-refresh-actions";
import { cx } from "@/components/ui";
import { DENSITIES, type DensityList, type ListDensity } from "@/lib/list-density";

/**
 * Phase 428: a list's Compact and Comfort rows as two joined buttons on the page itself, the current
 * one pressed (`aria-pressed`), like the catalog's layout switch. A click saves the same choice as
 * Table settings' Display density. `className` can hide it where the rows are cards (a phone).
 */
export function DensitySwitch({ list, density, className }: { list: DensityList; density: ListDensity; className?: string }) {
  const [state, action, pending] = useActionState(saveListDensityAction.bind(null, list), undefined);
  return (
    <form action={action} className={cx("flex items-center gap-2", className)} aria-busy={pending || undefined}>
      {state?.error ? (
        <span role="alert" className="text-[0.8rem] text-red-700">
          {state.error}
        </span>
      ) : null}
      <div role="group" aria-label="Row spacing" className="inline-flex h-[2rem] rounded border border-sd-input bg-white text-[0.8rem]">
        {(Object.keys(DENSITIES) as ListDensity[]).map((d, i) => (
          <button
            key={d}
            type="submit"
            name="density"
            value={d}
            aria-pressed={d === density}
            title={`${DENSITIES[d]} rows`}
            className={cx("relative flex cursor-pointer items-center px-2.5 first:rounded-l-[calc(var(--radius)-1px)] last:rounded-r-[calc(var(--radius)-1px)] focus-visible:z-10", i > 0 && "border-l border-sd-input", d === density ? "bg-indigo-50 font-semibold text-indigo-700" : "text-sd-text hover:bg-slate-50")}
          >
            {DENSITIES[d]}
          </button>
        ))}
      </div>
    </form>
  );
}
