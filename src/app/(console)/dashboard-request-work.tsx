"use client";

// Phase 437: the Activities dashboard's requests: a view (open, unassigned, overdue, due today), its
// first rows, and Pick up, Assign and Close for those ticked. A row's number opens the request at the
// side (the dashboard's DrillDown). Reading and acting are the drill-down pop-up's own, so the rows and
// totals are the request list's and every right is checked on the server.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cx } from "@/components/ui";
import type { Drill } from "@/lib/dashboards/drill";
import type { FormState } from "@/lib/form";
import { drillAction, drillBulkAction } from "./dashboard/drill-actions";
import { useTicks, workButton, workInput, workPrimary, WorkResult, WorkViews } from "./dashboard-work-parts";

type View = { key: string; label: string; href: string };

export function RequestWork({ views, first, stamp, closureCodes, askAcknowledgement }: { views: View[]; first: Drill; stamp: string; closureCodes: { id: string; name: string }[] | null; askAcknowledgement: boolean }) {
  const [key, setKey] = useState(views[0].key);
  const view = views.find((v) => v.key === key) ?? views[0];
  // The first view comes with the page; another is read when asked for, and again when the page is.
  const [other, setOther] = useState<{ href: string; stamp: string; drill: Drill } | null>(null);
  const [form, setForm] = useState<"assign" | "close" | null>(null);
  const [result, setResult] = useState<FormState>();
  const [acting, act] = useTransition();
  const router = useRouter();

  const isFirst = view.href === views[0].href;
  const current = !isFirst && other?.href === view.href && other.stamp === stamp;
  useEffect(() => {
    if (isFirst || current) return;
    let on = true;
    void drillAction(view.href).then((drill) => {
      if (on && drill) setOther({ href: view.href, stamp, drill });
    });
    return () => {
      on = false;
    };
  }, [isFirst, current, view.href, stamp]);

  const drill = isFirst ? first : other?.href === view.href ? other.drill : undefined;
  const rows = drill?.rows ?? [];
  const ticks = useTicks(rows.map((r) => r.id));
  const assignable = rows.some((r) => r.assign);
  const none = ticks.chosen.length === 0;

  const pick = (k: string) => {
    setKey(k);
    setForm(null);
    setResult(undefined);
    ticks.clear();
  };

  const run = (formData: FormData) => {
    for (const id of ticks.chosen) formData.append("ids", id);
    act(async () => {
      const r = await drillBulkAction("requests", formData);
      setResult(r);
      if (!r?.error) {
        setForm(null);
        ticks.clear();
      }
      router.refresh();
    });
  };
  const pickUp = () => {
    const f = new FormData();
    f.set("op", "pickup");
    run(f);
  };

  return (
    <div className="space-y-3">
      <WorkViews label="Requests shown" views={views} current={view.key} onPick={pick} />
      {assignable || closureCodes ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {assignable ? (
            <>
              <button type="button" onClick={pickUp} disabled={none || acting} className={workButton}>
                Pick up
              </button>
              <button type="button" onClick={() => setForm(form === "assign" ? null : "assign")} disabled={none || acting} aria-expanded={form === "assign"} className={workButton}>
                Assign
              </button>
            </>
          ) : null}
          {closureCodes ? (
            <button type="button" onClick={() => setForm(form === "close" ? null : "close")} disabled={none || acting} aria-expanded={form === "close"} className={workButton}>
              Close
            </button>
          ) : null}
          <span role="status" className="ml-1 text-[0.75rem] text-sd-muted">
            {acting ? "Working…" : none ? "Tick requests to work on them." : `${ticks.chosen.length} ticked`}
          </span>
        </div>
      ) : null}
      {form && !none && drill ? (
        <form
          // Not `action`: that would empty the fields also when nothing was changed.
          onSubmit={(e) => {
            e.preventDefault();
            run(new FormData(e.currentTarget));
          }}
          className="flex flex-wrap items-center gap-2 rounded-md bg-sd-canvas p-2"
        >
          <input type="hidden" name="op" value={form} />
          {form === "assign" ? (
            drill.assignFields.map((f) => (
              <select key={f.name} name={f.name} defaultValue="" aria-label={f.label} className={cx(workInput, "max-w-48")}>
                <option value="">{f.label}…</option>
                {f.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            ))
          ) : (
            <>
              <select name="closureCodeId" defaultValue="" aria-label="Closure code" className={cx(workInput, "max-w-48")}>
                <option value="">Closure code…</option>
                {closureCodes?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input name="resolution" maxLength={20000} aria-label="Resolution (for requests that have none yet)" placeholder="Resolution, where there is none yet" className={cx(workInput, "min-w-56 flex-1")} />
              <input name="comments" maxLength={5000} aria-label="Closure comments" placeholder="Closure comments" className={cx(workInput, "min-w-40 flex-1")} />
              {askAcknowledgement ? (
                <label className="flex items-center gap-1 text-[0.75rem] text-sd-text">
                  <input type="checkbox" name="acknowledged" /> The requesters accepted the fixes
                </label>
              ) : null}
            </>
          )}
          <button type="submit" disabled={acting} className={workPrimary}>
            {form === "assign" ? "Assign" : "Close"} {ticks.chosen.length}
          </button>
          <button type="button" onClick={() => setForm(null)} className="min-h-6 px-1 text-[0.75rem] text-sd-muted hover:underline">
            Cancel
          </button>
        </form>
      ) : null}
      <WorkResult result={result} />
      {drill === undefined ? (
        <p role="status" className="py-6 text-center text-[0.8125rem] text-sd-muted">
          Loading…
        </p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-[0.8125rem] text-sd-muted">No requests here.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-[0.8125rem]">
              <caption className="sr-only">{view.label} requests</caption>
              <thead className="text-left text-[0.75rem] text-sd-muted">
                <tr className="border-b border-sd-border">
                  <th scope="col" className="w-8 py-2">
                    <input type="checkbox" checked={ticks.all} onChange={ticks.toggleAll} aria-label="Tick every request shown" className="h-4 w-4 align-middle" />
                  </th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    Request
                  </th>
                  <th scope="col" className="hidden px-2 py-2 font-semibold @lg:table-cell">
                    Status
                  </th>
                  <th scope="col" className="hidden px-2 py-2 font-semibold @lg:table-cell">
                    Technician
                  </th>
                  <th scope="col" className="hidden px-2 py-2 font-semibold @lg:table-cell">
                    Due by
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sd-border">
                {rows.map((r) => (
                  <tr key={r.id} className={cx(ticks.has(r.id) && "bg-indigo-50/60")}>
                    <td className="py-2">
                      <input type="checkbox" checked={ticks.has(r.id)} onChange={() => ticks.toggle(r.id)} aria-label={`Tick ${r.ref}`} className="h-4 w-4 align-middle" />
                    </td>
                    <td className="min-w-0 px-2 py-2">
                      <Link href={r.href} className="line-clamp-2 break-words font-medium text-sd-title hover:text-indigo-700 hover:underline">
                        <span className="mr-1.5 whitespace-nowrap font-mono text-[0.75rem] font-normal text-sd-ref">{r.ref}</span>
                        {r.subject}
                      </Link>
                      {/* On a phone the subject has the row's width, and the rest stands below it. */}
                      <p className="mt-0.5 text-[0.75rem] text-sd-muted @lg:hidden">
                        {r.technician ?? (r.group ? `${r.group} (group)` : "Unassigned")}
                        {r.dueText ? ` · due ${r.dueText}` : ""}
                      </p>
                    </td>
                    <td className="hidden whitespace-nowrap px-2 py-2 text-sd-text @lg:table-cell">{r.status}</td>
                    <td className="hidden px-2 py-2 text-sd-text @lg:table-cell">{r.technician ?? <span className="text-sd-muted">{r.group ? `${r.group} (group)` : "Unassigned"}</span>}</td>
                    <td className="hidden whitespace-nowrap px-2 py-2 text-sd-text @lg:table-cell">{r.dueText ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="flex items-center justify-between gap-3 text-[0.75rem] text-sd-muted">
            <span>{drill.total > rows.length ? `The first ${rows.length} of ${drill.total}` : `${drill.total} request${drill.total === 1 ? "" : "s"}`}</span>
            {/* The list itself, not its pop-up. */}
            <Link href={view.href} data-no-drill className="font-medium text-indigo-700 hover:underline">
              Go to list
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
