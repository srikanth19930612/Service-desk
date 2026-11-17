"use client";

import { ChevronDown, Timer } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type KeyboardEvent, type SyntheticEvent } from "react";
import { assocPopover } from "@/components/screens";
import { cx } from "@/components/ui";
import type { FormState } from "@/lib/form";

export type RunningTimer = { id: string; name: string; mine: boolean; elapsed: string; startedOn: string };

const link = "text-[0.8125rem] font-medium text-indigo-700 hover:underline";
const button = "inline-flex h-7 items-center rounded border border-sd-input bg-white px-2.5 text-[0.8125rem] font-medium text-sd-title hover:bg-slate-50 disabled:opacity-60";

/**
 * Phase 230: the Properties row's worklog timer, as the reference has it: who is working on the
 * request, and under it each running timer (how long, whose, since when). The person starts their
 * own timer with comments, adds their worklog from it, or stops it without logging the time.
 * Buttons, not forms: the row may sit inside the quick update form.
 */
export function WorklogTimerMenu({
  text,
  timers,
  canEdit,
  start,
  stop,
  addHref,
}: {
  text: string;
  timers: RunningTimer[];
  canEdit: boolean;
  start: (comment: string) => Promise<FormState>;
  stop: () => Promise<FormState>;
  /** The Worklogs tab's Log time form, filled from the person's timer when it runs. */
  addHref: string;
}) {
  const [comment, setComment] = useState("");
  const [state, setState] = useState<FormState>(undefined);
  // The menu's contents exist only while it is open, so its controls are not on the page otherwise.
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const mineRuns = timers.some((t) => t.mine);
  const run = (act: () => Promise<FormState>) =>
    startTransition(async () => {
      const result = await act();
      setState(result);
      if (!result?.error) setComment("");
    });
  // The comments box stays out of the quick update form: its typing reveals nothing, Enter starts.
  const keep = (e: SyntheticEvent) => e.stopPropagation();
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    run(() => start(comment));
  };
  return (
    <details data-worklog-timer className="relative" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary aria-label="Worklog timer" className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded px-1 -ml-1 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
        <Timer className={cx("h-3.5 w-3.5 shrink-0", timers.length ? "text-green-700" : "text-slate-400")} aria-hidden />
        <span className="font-normal">{text}</span>
        <ChevronDown className="h-3 w-3 text-slate-500" aria-hidden />
      </summary>
      {open ? (
      <div className={cx(assocPopover, "w-72 space-y-3 font-normal lg:right-full lg:top-0 lg:mt-0 lg:mr-3")}>
        {timers.length ? (
          <ul className="space-y-3">
            {timers.map((t) => (
              <li key={t.id} data-timer className="space-y-1">
                <p className="text-sm font-semibold tabular-nums text-sd-title">{t.elapsed}</p>
                <p className="text-[0.8125rem] text-sd-title">{t.name}</p>
                <p className="text-xs text-sd-muted">Started on {t.startedOn}</p>
                {t.mine && canEdit ? (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      className={button}
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm("Stopping the timer will lose the worklog data. Stop it anyway? (Add my worklog keeps the time.)")) run(stop);
                      }}
                    >
                      Stop my timer
                    </button>
                    <Link href={addHref} className={link}>
                      Add my worklog
                    </Link>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {canEdit && !mineRuns ? (
          <div className="space-y-2">
            <input
              value={comment}
              onChange={(e) => {
                keep(e);
                setComment(e.target.value);
              }}
              onInput={keep}
              onKeyDown={onKey}
              maxLength={5000}
              aria-label="Add comments"
              placeholder="Add comments"
              className="block h-8 w-full rounded border border-sd-input bg-white px-2 text-[0.8125rem]"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={button} disabled={pending} onClick={() => run(() => start(comment))}>
                Start my timer
              </button>
              <Link href={addHref} className={link}>
                Add my worklog
              </Link>
            </div>
          </div>
        ) : null}
        {!canEdit && !timers.length ? <p className="text-[0.8125rem] text-sd-muted">No timer is running.</p> : null}
        {state?.error ? (
          <p role="alert" className="text-xs text-red-600">
            {state.error}
          </p>
        ) : state?.ok && state.message ? (
          <p role="status" className="text-xs text-green-700">
            {state.message}
          </p>
        ) : null}
      </div>
      ) : null}
    </details>
  );
}
