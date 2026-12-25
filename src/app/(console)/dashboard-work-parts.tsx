"use client";

// Phase 437: what the Activities dashboard's two work lists share: the row of views, the line an
// action answers with, and the ticks.
import { useState } from "react";
import { cx } from "@/components/ui";
import type { FormState } from "@/lib/form";

export const workButton = "inline-flex h-7 items-center rounded-md border border-sd-input bg-white px-2.5 text-[0.75rem] font-semibold text-sd-text transition-colors hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50";
export const workPrimary = "inline-flex h-7 items-center rounded-md bg-indigo-600 px-3 text-[0.75rem] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60";
export const workInput = "h-7 min-w-0 rounded-md border border-sd-input bg-white px-1.5 text-[0.75rem] text-sd-text";

export function WorkViews({ label, views, current, onPick }: { label: string; views: { key: string; label: string; count?: string }[]; current: string; onPick: (key: string) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {views.map((v) => (
        <button
          key={v.key}
          type="button"
          aria-pressed={v.key === current}
          onClick={() => onPick(v.key)}
          className={cx("inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-semibold transition-colors", v.key === current ? "bg-indigo-50 text-indigo-700" : "text-sd-muted hover:bg-sd-canvas hover:text-sd-title")}
        >
          {v.label}
          {v.count !== undefined ? <span className="tabular-nums">{v.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function WorkResult({ result }: { result: FormState }) {
  if (result?.error)
    return (
      <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[0.8125rem] text-red-800">
        {result.error}
      </p>
    );
  if (result?.message)
    return (
      <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
        {result.message}
      </p>
    );
  return null;
}

/** The ticked rows, by id; one that has left the list is not counted any more. */
export function useTicks(ids: string[]) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const chosen = ids.filter((id) => ticked.has(id));
  const all = ids.length > 0 && chosen.length === ids.length;
  return {
    chosen,
    all,
    has: (id: string) => ticked.has(id),
    toggle: (id: string) =>
      setTicked((s) => {
        const next = new Set(s);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    toggleAll: () => setTicked(all ? new Set() : new Set(ids)),
    clear: () => setTicked(new Set()),
  };
}
