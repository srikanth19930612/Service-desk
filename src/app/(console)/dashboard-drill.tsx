"use client";

// Phase 377: the drill-down pop-up. A number on the dashboard that opens the requests list opens
// this instead: the first of exactly those requests, each with Pick up (when unassigned) and Assign
// where the person may assign it, and "Go to list" for all of them. A modified click (new tab,
// new window) still opens the list, as does any address the pop-up does not read.
// Phase 389: the problems, changes and releases lists too.
// Phase 437: Home uses it as well, and a link to one record (a request, task, reminder or
// announcement) opens that record in a panel at the side, also from a row of the pop-up: the list
// then moves over to make room for it. Links marked data-no-drill are left alone.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { drillAction, drillBulkAction } from "./dashboard/drill-actions";
import type { Drill } from "@/lib/dashboards/drill";
import { cx } from "@/components/ui";
import { isDrillList, recordLink } from "@/lib/panel-links";
import { RecordPanel } from "./record-panel";
import { crossFilterOf, crossFiltersIn } from "@/lib/dashboards/cross-filter";
import type { FormState } from "@/lib/form";

const small = "inline-flex h-7 items-center rounded-md border border-sd-border bg-white px-2 text-[0.75rem] font-semibold text-sd-text hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50";

/** The record links in the same list as this one, of its kind, in order: what the panel's arrows go through. */
function linksBeside(a: Element, href: string): string[] {
  const kind = recordLink(href)?.kind;
  const list = a.closest("ul, ol, tbody");
  const all = [...(list?.querySelectorAll("a[href]") ?? [])].map((x) => x.getAttribute("href") ?? "").filter((h) => recordLink(h)?.kind === kind);
  const once = [...new Set(all)];
  return once.includes(href) ? once : [href];
}

/** `stamp` changes when the page was read again, and with it the record in the panel. */
export function DrillDown({ children, stamp }: { children: ReactNode; stamp?: string }) {
  const [target, setTarget] = useState<{ href: string; title: string } | null>(null);
  // undefined while loading.
  const [drill, setDrill] = useState<Drill | null | undefined>(undefined);
  const [result, setResult] = useState<FormState>();
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // The record at the side, with those of the list it was opened from.
  const [record, setRecord] = useState<{ href: string; hrefs: string[] } | null>(null);
  const router = useRouter();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (target && !d.open) d.showModal();
    if (!target && d.open) d.close();
  }, [target]);

  const open = (href: string, title: string) => {
    setRecord(null);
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

  // Phase 386: what the number would filter the dashboard by (the dashboard page only; none already set).
  const here = typeof window === "undefined" ? null : new URL(window.location.href);
  const cross = target && here?.pathname === "/dashboard" ? crossFilterOf(target.href, crossFiltersIn(Object.fromEntries(here.searchParams))) : null;
  const filterDashboard = () => {
    if (!cross || !here) return;
    here.searchParams.set(cross.key, cross.value);
    setTarget(null);
    router.push(`${here.pathname}?${here.searchParams.toString()}`);
  };

  const onClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest("a[href]");
    if (!a || !e.currentTarget.contains(a) || a.getAttribute("target") || a.hasAttribute("data-no-drill")) return;
    const href = a.getAttribute("href") ?? "";
    if (recordLink(href)) {
      e.preventDefault();
      // An enlarged widget lies above everything: it goes back to its place first.
      a.closest<HTMLElement>(":popover-open")?.hidePopover();
      setRecord({ href, hrefs: linksBeside(a, href) });
      return;
    }
    // The pop-up's own "Go to list" opens the list.
    if (dialog.current?.contains(a) || !isDrillList(href)) return;
    e.preventDefault();
    // The link's own name: its label, or its text as shown ("12 Unassigned", not "12Unassigned").
    open(href, (a.getAttribute("aria-label") || (a as HTMLElement).innerText || "Requests").trim().replace(/\s+/g, " "));
  };

  /** Reads the pop-up's records again, after a change to one of them. */
  const reread = async () => {
    if (target) setDrill(await drillAction(target.href));
  };

  const act = (formData: FormData) => {
    if (!target) return;
    start(async () => {
      const r = await drillBulkAction(drill?.module ?? "requests", formData);
      setResult(r);
      await reread();
      // The dashboard's numbers change with it.
      router.refresh();
    });
  };

  const close = () => {
    setTarget(null);
    setRecord(null);
  };
  const closeRecord = useCallback(() => {
    // The focus goes back to the link the record was opened from, or stepped to.
    const back = record ? root.current?.querySelector<HTMLElement>(`${target ? "dialog[open] " : ""}a[href="${CSS.escape(record.href)}"]`) : null;
    setRecord(null);
    back?.focus();
  }, [record, target]);
  const showRecord = useCallback((href: string) => setRecord((r) => (r ? { ...r, href } : r)), []);
  const panel = record ? <RecordPanel href={record.href} hrefs={record.hrefs} onShow={showRecord} onClose={closeRecord} onChanged={() => void reread()} stamp={stamp} /> : null;
  // With a record beside it, the list keeps the columns that name its rows.
  const beside = record ? "md:hidden" : undefined;
  const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div ref={root} onClickCapture={onClickCapture} data-drill-links>
      {children}
      {target ? null : panel}
      <dialog ref={dialog} onClose={close} aria-labelledby="drill-title" className={cx("rounded-lg p-0 shadow-xl backdrop:bg-black/30", record ? "w-[94vw] md:ml-3 md:mr-auto md:w-[calc(100vw-min(44rem,62vw)-2.25rem)]" : "w-[min(60rem,94vw)]")}>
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
                Loading…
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
                    ? `No ${drill.noun.many}.`
                    : `${drill.total} ${drill.total === 1 ? drill.noun.one : drill.noun.many}${drill.total > drill.rows.length ? `; the first ${drill.rows.length} are shown` : ""}.`}
                </p>
                {drill.rows.length ? (
                  <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-[0.8125rem]">
                      <caption className="sr-only">{target.title}</caption>
                      <thead className="sticky top-0 bg-slate-50 text-left text-[0.75rem] font-semibold text-sd-muted">
                        <tr>
                          <th scope="col" className="px-3 py-2">{drill.noun.one.charAt(0).toUpperCase() + drill.noun.one.slice(1)}</th>
                          <th scope="col" className="px-3 py-2">{drill.module === "requests" ? "Subject" : "Title"}</th>
                          <th scope="col" className={cx("px-3 py-2", beside)}>Status</th>
                          <th scope="col" className={cx("px-3 py-2", beside)}>{drill.labels.who}</th>
                          <th scope="col" className="px-3 py-2">{drill.labels.due}</th>
                          <th scope="col" className={cx("px-3 py-2", beside)}>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {drill.rows.map((r) => (
                          <tr key={r.id} data-peeking={record?.href === r.href ? "" : undefined}>
                            <td className="whitespace-nowrap px-3 py-2">
                              <Link href={r.href} className="font-semibold text-indigo-700 hover:underline">
                                {r.ref}
                              </Link>
                            </td>
                            <td className="px-3 py-2">{r.subject}</td>
                            <td className={cx("whitespace-nowrap px-3 py-2", beside)}>{r.status}</td>
                            <td className={cx("whitespace-nowrap px-3 py-2", beside)}>{r.technician ?? (r.group ? `${r.group} (group)` : "Unassigned")}</td>
                            <td className="whitespace-nowrap px-3 py-2">{r.due ? dateTime(r.due) : "—"}</td>
                            <td className={cx("px-3 py-2", beside)}>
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
                                    {drill.assignFields.map((f) => (
                                      <select key={f.name} name={f.name} defaultValue="" aria-label={`${f.label} for ${r.ref}`} className="h-7 max-w-[10rem] rounded-md border border-sd-border bg-white px-1 text-[0.75rem]">
                                        <option value="">{f.label}…</option>
                                        {f.options.map((o) => (
                                          <option key={o.id} value={o.id}>
                                            {o.name}
                                          </option>
                                        ))}
                                      </select>
                                    ))}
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
        {/* In the dialog, so that it lies above it and stays in use with it. */}
        {target ? panel : null}
      </dialog>
    </div>
  );
}
