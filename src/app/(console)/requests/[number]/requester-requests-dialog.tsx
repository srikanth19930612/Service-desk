"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { REQUESTER_PAGE_SIZE, REQUESTER_VIEWS, requesterRange, type RequesterRequestRow, type RequesterView } from "@/lib/requests/requester-requests";

type Result = { total: number; page: number; rows: RequesterRequestRow[] };
const iconTool = "inline-flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:opacity-40";

/**
 * Phase 236: the reference's "View Requests by <requester>": the requester's requests in a view
 * (all, pending, on hold, completed, open, closed), ten to a page, read when the dialog opens and
 * when the view or page changes. Its contents exist only while it is open.
 */
export function RequesterRequestsDialog({ number, requester }: { number: number; requester: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<RequesterView>("all");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    fetch(`/requests/${number}/requester-requests?view=${view}&page=${page}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Result>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (!live) return;
        setResult(data);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [open, view, page, number]);

  const last = result ? Math.max(1, Math.ceil(result.total / REQUESTER_PAGE_SIZE)) : 1;
  return (
    <>
      <button
        type="button"
        className="text-[0.8667rem] text-indigo-700 hover:underline"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Previous requests
      </button>
      <dialog
        ref={dialog}
        onClose={() => {
          setOpen(false);
          setResult(null);
          setPage(1);
          setView("all");
        }}
        aria-labelledby="requester-requests-title"
        className="w-[min(60rem,94vw)] rounded-lg p-0 text-[0.8667rem] shadow-xl backdrop:bg-black/30"
      >
        {open ? (
          <div>
            <div className="flex items-center justify-between border-b border-sd-border px-4 py-2.5">
              <h2 id="requester-requests-title" className="font-semibold">
                View requests by {requester}
              </h2>
              <button type="button" aria-label="Close" className={iconTool} onClick={() => dialog.current?.close()}>
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <select
                aria-label="Requests by the requester"
                value={view}
                onChange={(e) => {
                  setView(e.target.value as RequesterView);
                  setPage(1);
                }}
                className="h-7 rounded border border-sd-input bg-white px-1.5"
              >
                {(Object.keys(REQUESTER_VIEWS) as RequesterView[]).map((v) => (
                  <option key={v} value={v}>
                    {REQUESTER_VIEWS[v]}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1 text-sd-muted">
                <span data-range>{result ? requesterRange(result.page, result.total) : "…"}</span>
                <button type="button" aria-label="Previous page" className={iconTool} disabled={!result || result.page <= 1} onClick={() => setPage((result?.page ?? 2) - 1)}>
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" aria-label="Next page" className={iconTool} disabled={!result || result.page >= last} onClick={() => setPage((result?.page ?? 0) + 1)}>
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>
            {failed ? (
              <p role="alert" className="px-4 pb-4 text-red-600">
                The requests could not be read. Try again.
              </p>
            ) : (
              <div className="max-h-[60vh] overflow-auto px-4 pb-4">
                <table className="min-w-full">
                  <thead className="border-y border-sd-border text-left text-xs font-medium text-sd-muted">
                    <tr>
                      {["ID", "Subject", "Requester name", "Technician", "Due by date", "Status", "Created date"].map((h) => (
                        <th key={h} className="whitespace-nowrap px-2 py-2 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sd-border">
                    {result && result.rows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-2 py-6 text-center text-sd-muted">
                          No requests here.
                        </td>
                      </tr>
                    ) : null}
                    {result?.rows.map((r) => (
                      <tr key={r.number} className={cx(r.number === number && "bg-indigo-50/60")}>
                        <td className="whitespace-nowrap px-2 py-2 font-mono text-[0.75rem] text-sd-ref">{r.ref}</td>
                        <td className="px-2 py-2">
                          <Link href={`/requests/${r.number}`} className="text-sd-title hover:text-indigo-700 hover:underline">
                            {r.subject}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-2 py-2">{r.requester}</td>
                        <td className="whitespace-nowrap px-2 py-2">{r.technician ?? "Unassigned"}</td>
                        <td className="whitespace-nowrap px-2 py-2">{r.dueBy ?? "—"}</td>
                        <td className="whitespace-nowrap px-2 py-2">{r.status}</td>
                        <td className="whitespace-nowrap px-2 py-2">{r.created}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </dialog>
    </>
  );
}
