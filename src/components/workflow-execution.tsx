// The reference's workflow execution view of a change or release (Phase 143): Start, each stage
// with its statuses, End; the current status highlighted, and with "Highlight executed path" on,
// everything the record has not been through faded.
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { cx } from "@/components/ui";
import type { WorkflowStage } from "@/lib/workflow-execution";
import { statusKey, type ExecutedPath } from "@/lib/workflow-path";

export function WorkflowExecution({
  heading,
  workflowName,
  icon,
  reference,
  title,
  statusLine,
  closeHref,
  toggleHref,
  highlight,
  stages,
  current,
  path,
  steps,
}: {
  heading: string;
  workflowName: string;
  icon: ReactNode;
  reference: string;
  title: string;
  statusLine: string;
  closeHref: string;
  toggleHref: string;
  highlight: boolean;
  stages: WorkflowStage[];
  current: { stage: string; status: string };
  path: ExecutedPath;
  /** Phase 404: what the workflow does at its statuses (its conditions and steps), written out. */
  steps?: { key: string; when: string; then: string }[];
}) {
  const faded = (on: boolean) => highlight && !on && "opacity-30";
  const arrow = <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />;
  const ended = path.stages.has(stages[stages.length - 1]?.key ?? "");
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <h1 className="text-base font-semibold text-slate-900">{heading}</h1>
            <p className="text-xs text-slate-500">{workflowName}</p>
          </div>
          <div className="flex items-center gap-2">
            {icon}
            <div>
              <div className="text-sm font-medium text-slate-900">{title}</div>
              <div className="text-xs text-slate-500">
                {reference} · {statusLine}
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Link href={toggleHref} role="switch" aria-checked={highlight} className="flex items-center gap-2 text-sm text-slate-700">
            <span className={cx("relative inline-flex h-5 w-9 items-center rounded-full transition", highlight ? "bg-green-600" : "bg-slate-300")} aria-hidden>
              <span className={cx("inline-block h-4 w-4 rounded-full bg-white shadow transition", highlight ? "translate-x-4" : "translate-x-0.5")} />
            </span>
            Highlight executed path
          </Link>
          <Link href={closeHref} aria-label="Close the workflow" className="rounded p-1 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" aria-hidden />
          </Link>
        </div>
      </header>

      <ol aria-label="Workflow" className="flex flex-wrap items-center gap-3">
        <li className="flex items-center gap-3">
          <span className="rounded border-2 border-amber-400 bg-white px-4 py-1.5 text-sm font-medium text-slate-900">Start</span>
          {arrow}
        </li>
        {stages.map((s, i) => {
          const visited = path.stages.has(s.key);
          return (
            <li key={s.key} className="flex items-center gap-3">
              <section aria-label={`Stage ${i + 1}: ${s.label}`} aria-current={s.key === current.stage ? "step" : undefined} className={cx("w-44 rounded-md border bg-white shadow-sm", s.key === current.stage ? "border-indigo-400" : "border-slate-200", faded(visited))}>
                <div className="rounded-t-md border-b border-slate-200 bg-teal-50 px-3 py-1.5">
                  <div className="text-[0.75rem] uppercase tracking-wide text-teal-700">Stage {i + 1}</div>
                  <div className="text-sm font-medium text-slate-900">{s.label}</div>
                </div>
                <ul className="divide-y divide-slate-100 text-xs">
                  {s.statuses.length ? null : <li className="px-3 py-1.5 text-slate-400">No statuses</li>}
                  {s.statuses.map((st) => {
                    const isCurrent = s.key === current.stage && st.name === current.status;
                    const passed = path.statuses.has(statusKey(s.key, st.name));
                    return (
                      <li
                        key={st.name}
                        aria-current={isCurrent ? "true" : undefined}
                        className={cx("flex items-center gap-1.5 px-3 py-1.5", isCurrent ? "bg-amber-200 font-medium text-slate-900" : "text-slate-600", !isCurrent && faded(passed))}
                      >
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: st.color ?? "#94a3b8" }} aria-hidden />
                        {st.name}
                        {highlight && passed && !isCurrent ? <span className="sr-only"> (passed)</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
              {arrow}
            </li>
          );
        })}
        <li>
          <span className={cx("rounded border border-slate-300 bg-white px-4 py-1.5 text-sm text-slate-700", faded(ended))}>End</span>
        </li>
      </ol>
      {highlight ? <p className="text-xs text-slate-500">Stages and statuses the record has not been through are faded; the current status is marked.</p> : null}
      {steps?.length ? (
        <section aria-label="Steps of this workflow" className="max-w-3xl rounded-md border border-slate-200 bg-white p-3">
          <h2 className="text-sm font-medium text-slate-900">Steps of this workflow</h2>
          <ul className="mt-2 space-y-1 text-xs text-slate-600">
            {steps.map((s) => (
              <li key={s.key}>
                <span className="font-medium text-slate-900">{s.when}</span>: {s.then}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
