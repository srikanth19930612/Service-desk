"use client";

// Phase 377: the drill-down pop-up. A number on the dashboard that opens the requests list opens
// this instead: the first of exactly those requests, each with Pick up (when unassigned) and Assign
// where the person may assign it, and "Go to list" for all of them. A modified click (new tab,
// new window) still opens the list, as does any address the pop-up does not read.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { bulkAction } from "./requests/actions";
import { drillAction } from "./dashboard/drill-actions";
import type { Drill } from "@/lib/dashboards/drill";
import { crossFilterOf, crossFiltersIn } from "@/lib/dashboards/cross-filter";
import type { FormState } from "@/lib/form";

const small = "inline-flex h-7 items-center rounded-md border border-sd-border bg-white px-2 text-[0.75rem] font-semibold text-sd-text hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50";

/** Whether a link opens the requests list. */
function isRequestList(href: string) {
  return href === "/requests" || href.startsWith("/requests?");
}

export function DrillDown({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<{ href: string; title: string } | null>(null);
  // undefined while loading.
  const [drill, setDrill] = useState<Drill | null | undefined>(undefined);
  const [result, setResult] = useState<FormState>();
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (target && !d.open) d.showModal();
    if (!target && d.open) d.close();
  }, [target]);

  const open = (href: string, title: string) => {
    setTarget({ href, title });
    setDrill(undefined);
    setResult(undefined);
    start(async () => {
      const d = await drillAction(href);
      // An address the pop-up does not read is opened as before.
      if (!d) {
        setTarget(null);
        router.push(href);
        return;
      }
      setDrill(d);
    });
  };

  // Phase 386: what the number would filter the dashboard by (Home only; none already set).
  const here = typeof window === "undefined" ? null : new URL(window.location.href);
  const cross = target && here?.pathname === "/" ? crossFilterOf(target.href, crossFiltersIn(Object.fromEntries(here.searchParams))) : null;
  const filterDashboard = () => {
    if (!cross || !here) return;
    here.searchParams.set(cross.key, cross.value);
    setTarget(null);
    router.push(`${here.pathname}?${here.searchParams.toString()}`);
  };

  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest("a[href]");
    // The pop-up's own links ("Go to list", a request) open as links.
    if (!a || !e.currentTarget.contains(a) || dialog.current?.contains(a) || a.getAttribute("target")) return;
    const href = a.getAttribute("href") ?? "";
    if (!isRequestList(href)) return;
    e.preventDefault();
    // The link's own name: its label, or its text as shown ("12 Unassigned", not "12Unassigned").
    open(href, (a.getAttribute("aria-label") || (a as HTMLElement).innerText || "Requests").trim().replace(/\s+/g, " "));
  };

  const act = (formData: FormData) => {
    if (!target) return;
    start(async () => {
      const r = await bulkAction(undefined, formData);
      setResult(r);
      setDrill(await drillAction(target.href));
      // The dashboard's numbers change with it.
      router.refresh();
    });
  };

  const close = () => setTarget(null);
  const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div onClickCapture={onClickCapture}>
      {children}
      <dialog ref={dialog} onClose={close} aria-labelledby="drill-title" className="w-[min(60rem,94vw)] rounded-lg p-0 shadow-xl backdrop:bg-black/30">
        <div className="flex items-center justify-between gap-3 border-b border-sd-border px-4 py-3">
          <h2 id="drill-title" className="min-w-0 text-[1.0667rem] font-semibold text-sd-title">
            {target?.title}
          </h2>
          <button type="button" onClick={close} aria-label="Close" className="rounded px-2 text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        {target ? (
          <div className="space-y-3 px-4 py-3">
            {drill === undefined ? (
              <p role="status" className="text-sm text-sd-muted">
                Loading the requests…
              </p>
            ) : drill ? (
              <>
                {result?.error ? (
                  <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                    {result.error}
                  </p>
                ) : result?.message ? (
                  <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
                    {result.message}
                  </p>
                ) : null}
                <p className="text-sm text-sd-muted" aria-live="polite">
                  {drill.total === 0
                    ? "No requests."
                    : `${drill.total} ${drill.total === 1 ? "request" : "requests"}${drill.total > drill.rows.length ? `; the first ${drill.rows.length} are shown` : ""}.`}
                </p>
                {drill.rows.length ? (
                  <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-[0.8125rem]">
                      <caption className="sr-only">{target.title}</caption>
                      <thead className="sticky top-0 bg-slate-50 text-left text-[0.75rem] font-semibold text-sd-muted">
                        <tr>
                          <th scope="col" className="px-3 py-2">Request</th>
                          <th scope="col" className="px-3 py-2">Subject</th>
                          <th scope="col" className="px-3 py-2">Status</th>
                          <th scope="col" className="px-3 py-2">Technician</th>
                          <th scope="col" className="px-3 py-2">Due by</th>
                          <th scope="col" className="px-3 py-2">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drill.rows.map((r) => (
                          <tr key={r.id}>
                            <td className="whitespace-nowrap px-3 py-2">
                              <Link href={`/requests/${r.number}`} className="font-semibold text-indigo-700 hover:underline">
                                {r.ref}
                              </Link>
                            </td>
                            <td className="px-3 py-2">{r.subject}</td>
                            <td className="whitespace-nowrap px-3 py-2">{r.status}</td>
                            <td className="whitespace-nowrap px-3 py-2">{r.technician ?? (r.group ? `${r.group} (group)` : "Unassigned")}</td>
                            <td className="whitespace-nowrap px-3 py-2">{r.due ? dateTime(r.due) : "—"}</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                {r.pickUp ? (
                                  <form action={act}>
                                    <input type="hidden" name="ids" value={r.id} />
                                    <input type="hidden" name="op" value="pickup" />
                                    <button type="submit" disabled={pending} aria-label={`Pick up ${r.ref}`} className={small}>
                                      Pick up
                                    </button>
                                  </form>
                                ) : null}
                                {r.assign ? (
                                  <form action={act} className="flex items-center gap-1">
                                    <input type="hidden" name="ids" value={r.id} />
                                    <input type="hidden" name="op" value="assign" />
                                    <select name="technicianId" defaultValue="" aria-label={`Technician for ${r.ref}`} className="h-7 max-w-[10rem] rounded-md border border-sd-border bg-white px-1 text-[0.75rem]">
                                      <option value="">Technician…</option>
                                      {drill.technicians.map((t) => (
                                        <option key={t.id} value={t.id}>
                                          {t.name}
                                        </option>
                                      ))}
                                    </select>
                                    <select name="groupId" defaultValue="" aria-label={`Group for ${r.ref}`} className="h-7 max-w-[9rem] rounded-md border border-sd-border bg-white px-1 text-[0.75rem]">
                                      <option value="">Group…</option>
                                      {drill.groups.map((g) => (
                                        <option key={g.id} value={g.id}>
                                          {g.name}
                                        </option>
                                      ))}
                                    </select>
                                    <button type="submit" disabled={pending} aria-label={`Assign ${r.ref}`} className={small}>
                                      Assign
                                    </button>
                                  </form>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
              </>
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-sd-border pt-3">
              {/* Phase 386: a number of one priority or technician can narrow the whole dashboard. */}
              {cross ? (
                <button type="button" onClick={filterDashboard} className="mr-auto text-sm font-semibold text-indigo-700 hover:underline">
                  Filter the dashboard by this
                </button>
              ) : null}
              <Link href={target.href} onClick={close} className="text-sm font-semibold text-indigo-700 hover:underline">
                Go to list
              </Link>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
