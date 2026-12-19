"use client";

// Phase 394: choosing several things from a list by ticking them, on any screen. Posts the ticked
// values under `name`, as a multi-select did, so the forms that read it are unchanged.
import { useState } from "react";
import { cx } from "@/components/ui";

/** Longer lists get a box to find a choice by its words. */
const FIND_FROM = 9;

export function CheckList({
  id,
  name,
  label,
  options,
  defaultValue = [],
  empty = "Nothing to choose from.",
}: {
  id?: string;
  name: string;
  /** The field's name, for screen readers. */
  label: string;
  options: { value: string; label: string }[];
  defaultValue?: string[];
  empty?: string;
}) {
  const [find, setFind] = useState("");
  const [chosen, setChosen] = useState(() => options.filter((o) => defaultValue.includes(o.value)).length);
  // The ones chosen when the form opened come first, so a long list shows them at once.
  const [first] = useState(() => new Set(defaultValue));
  const ordered = [...options.filter((o) => first.has(o.value)), ...options.filter((o) => !first.has(o.value))];
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shows = (o: { label: string }) => words.every((w) => o.label.toLowerCase().includes(w));
  const none = words.length > 0 && !options.some(shows);
  return (
    <div id={id ?? name} role="group" aria-label={label} data-check-list={name} className="mt-1 rounded-[0.625rem] border border-sd-input bg-white text-[0.8125rem] text-sd-title">
      {options.length >= FIND_FROM ? (
        <div className="flex items-center gap-2 border-b border-sd-border px-2 py-1.5">
          <input
            type="search"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            // Enter here looks for a choice; it must not send the form.
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
            placeholder="Find…"
            aria-label="Find a choice"
            autoComplete="off"
            className="h-7 min-w-0 flex-1 rounded-md bg-transparent px-1.5 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
          />
          <span aria-live="polite" className="shrink-0 text-xs text-sd-muted">
            {chosen} chosen
          </span>
        </div>
      ) : null}
      <div className="max-h-44 overflow-y-auto p-1">
        {ordered.map((o) => (
          // Hidden, not removed: a ticked one stays ticked while the list is narrowed.
          <label key={o.value} hidden={!shows(o)} className={cx("cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 leading-5 hover:bg-slate-50 has-[:checked]:bg-indigo-50", shows(o) && "flex")}>
            <input type="checkbox" name={name} value={o.value} defaultChecked={first.has(o.value)} onChange={(e) => setChosen((n) => n + (e.target.checked ? 1 : -1))} className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" />
            <span className="min-w-0 break-words">{o.label}</span>
          </label>
        ))}
        {options.length === 0 || none ? <p className="px-2 py-1.5 text-sd-muted">{none ? "No choice has these words." : empty}</p> : null}
      </div>
    </div>
  );
}
