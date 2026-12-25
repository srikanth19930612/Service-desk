"use client";

// Phase 437: the Activities dashboard's tasks: the person's open tasks, those overdue or due this
// week, or everyone's, with Pick up and Close for those ticked. A task's title opens it at the side.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cx } from "@/components/ui";
import { TASK_VIEWS, type TaskView } from "@/lib/dashboards/task-views";
import type { WorkTasks } from "@/lib/dashboards/work-tasks";
import type { FormState } from "@/lib/form";
import { workTasksAction, workTasksBulkAction } from "./dashboard/work-actions";
import { useTicks, workButton, WorkResult, WorkViews } from "./dashboard-work-parts";

export function TaskWork({ first, stamp }: { first: WorkTasks; stamp: string }) {
  const [view, setView] = useState<TaskView>(first.view);
  const [other, setOther] = useState<{ stamp: string; tasks: WorkTasks } | null>(null);
  const [result, setResult] = useState<FormState>();
  const [acting, act] = useTransition();
  const router = useRouter();

  const isFirst = view === first.view;
  const current = !isFirst && other?.tasks.view === view && other.stamp === stamp;
  useEffect(() => {
    if (isFirst || current) return;
    let on = true;
    void workTasksAction(view).then((tasks) => {
      if (on && tasks) setOther({ stamp, tasks });
    });
    return () => {
      on = false;
    };
  }, [isFirst, current, view, stamp]);

  const tasks = isFirst ? first : other?.tasks.view === view ? other.tasks : undefined;
  const rows = tasks?.rows ?? [];
  const ticks = useTicks(rows.map((r) => r.href));
  const none = ticks.chosen.length === 0;
  const total = first.counts[view];

  const pick = (v: string) => {
    setView(v as TaskView);
    setResult(undefined);
    ticks.clear();
  };
  const run = (op: "pickup" | "close") => {
    const chosen = ticks.chosen;
    act(async () => {
      const r = await workTasksBulkAction(op, chosen);
      setResult(r);
      if (!r?.error) ticks.clear();
      router.refresh();
    });
  };

  return (
    <div className="space-y-3">
      <WorkViews
        label="Tasks shown"
        views={(Object.keys(TASK_VIEWS) as TaskView[]).map((k) => ({ key: k, label: TASK_VIEWS[k], count: `${first.counts[k].n}${first.counts[k].more ? "+" : ""}` }))}
        current={view}
        onPick={pick}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => run("close")} disabled={none || acting} aria-label="Close the ticked tasks" className={workButton}>
          Close
        </button>
        {view === "all" ? (
          <button type="button" onClick={() => run("pickup")} disabled={none || acting} aria-label="Pick up the ticked tasks" className={workButton}>
            Pick up
          </button>
        ) : null}
        <span role="status" className="ml-1 text-[0.75rem] text-sd-muted">
          {acting ? "Working…" : none ? "Tick tasks to work on them." : `${ticks.chosen.length} ticked`}
        </span>
      </div>
      <WorkResult result={result} />
      {tasks === undefined ? (
        <p role="status" className="py-6 text-center text-[0.8125rem] text-sd-muted">
          Loading…
        </p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-[0.8125rem] text-sd-muted">No tasks here.</p>
      ) : (
        <>
          <ul aria-label={`Tasks: ${TASK_VIEWS[view]}`} className="divide-y divide-sd-border border-t border-sd-border">
            {rows.map((t) => (
              <li key={t.href} className={cx("flex items-start gap-2.5 py-2", ticks.has(t.href) && "bg-indigo-50/60")}>
                <input type="checkbox" checked={ticks.has(t.href)} onChange={() => ticks.toggle(t.href)} aria-label={`Tick ${t.title}`} className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <Link href={t.href} className="line-clamp-2 break-words text-[0.8125rem] font-medium text-sd-title hover:text-indigo-700 hover:underline">
                    {t.title}
                  </Link>
                  <p className="mt-0.5 text-[0.75rem] text-sd-muted">
                    {t.ref}
                    {view === "all" ? ` · ${t.owner ?? "no owner"}` : null}
                    {t.due ? <span className={cx(t.overdue && "font-medium text-red-700")}> · {t.overdue ? `overdue · ${t.due}` : `due ${t.due}`}</span> : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {total.n > rows.length || total.more ? (
            <p className="flex items-center justify-between gap-3 text-[0.75rem] text-sd-muted">
              <span>
                The first {rows.length} of {total.n}
                {total.more ? "+" : ""}
              </span>
              <Link href="/activities" className="font-medium text-indigo-700 hover:underline">
                All tasks
              </Link>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
