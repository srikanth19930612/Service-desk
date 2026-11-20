"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { cx } from "@/components/ui";
import { EXPORT_SCOPES, exportHref, type ExportScope } from "@/lib/requests/export-scope";

const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] cursor-pointer list-none items-center justify-center rounded text-slate-600 hover:bg-slate-100";

/**
 * Phase 233: the reference's Data Export (CSV) on the request list: all data (up to 10,000
 * records), all data from the current view, or the requests ticked in it (offered once some are).
 * The file downloads at once (the reference sends it by email). The menu's contents exist only while
 * it is open.
 */
export function RequestExportMenu({ viewQuery, selected = [] }: { viewQuery: string; selected?: string[] }) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ExportScope>("view");
  const chosen: ExportScope = scope === "selected" && selected.length === 0 ? "view" : scope;
  return (
    <details data-menu="export" className="relative" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary title="Data export (CSV)" aria-label="Data export (CSV)" className={iconTool}>
        <Download className="h-4 w-4" aria-hidden />
      </summary>
      {open ? (
        <div className="absolute right-0 z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 text-[0.8667rem] shadow-lg">
          <p className="font-semibold text-sd-title">Data export (CSV)</p>
          <fieldset className="mt-2 space-y-1.5">
            <legend className="mb-1 text-sd-muted">Select data to export</legend>
            {(Object.keys(EXPORT_SCOPES) as ExportScope[]).map((s) => {
              const disabled = s === "selected" && selected.length === 0;
              return (
                <label key={s} className={cx("flex items-center gap-2", disabled && "text-sd-muted")}>
                  <input type="radio" name="export-scope" value={s} checked={chosen === s} disabled={disabled} onChange={() => setScope(s)} />
                  {EXPORT_SCOPES[s]}
                  {s === "selected" && selected.length ? <span className="text-sd-muted">({selected.length})</span> : null}
                </label>
              );
            })}
          </fieldset>
          {/* A plain link: the file downloads without a client-side navigation. */}
          <a
            href={exportHref(chosen, viewQuery, selected)}
            download
            className="mt-3 inline-flex h-7 items-center rounded bg-indigo-600 px-3 font-semibold text-white hover:bg-indigo-700"
          >
            Export
          </a>
        </div>
      ) : null}
    </details>
  );
}
