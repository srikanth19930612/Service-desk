"use client";

// Phase 195: the purchase order list's Data Export (CSV), as the reference has it: a menu in the
// list's tools with its three choices. The file is made at once (the reference mails it when it is
// ready); Selected data takes the rows ticked on the page (`form`'s "ids" checkboxes).
import { Download } from "lucide-react";
import { useRef, useState } from "react";
import { cx, listToolButton } from "@/components/ui";
import { EXPORT_CHOICES, EXPORT_LABELS, type ExportChoice } from "@/lib/purchases/export";

const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] items-center justify-center rounded text-slate-600 hover:bg-slate-100";

export function ListExport({ href, form, noun }: { href: string; form: string; noun: string }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [choice, setChoice] = useState<ExportChoice>("view");
  const [error, setError] = useState("");

  function exportNow() {
    const url = new URL(href, window.location.origin);
    url.searchParams.set("data", choice);
    if (choice === "selected") {
      const ticked = [...document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="ids"][form="${form}"]:checked`)].map((i) => i.value);
      if (!ticked.length) {
        setError(`Select the ${noun} to export.`);
        return;
      }
      for (const id of ticked) url.searchParams.append("ids", id);
    }
    setError("");
    if (menu.current) menu.current.open = false;
    // A CSV attachment: the browser saves it and the list stays where it is.
    window.location.assign(url.toString());
  }

  return (
    <details ref={menu} data-menu="export" className="relative">
      <summary title="Data export (CSV)" aria-label="Data export (CSV)" className={cx(iconTool, "cursor-pointer list-none")}>
        <Download className="h-4 w-4" aria-hidden />
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 text-[0.8rem] shadow-lg">
        <p className="font-semibold text-sd-title">Data export (CSV)</p>
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-sd-muted">Select data to export</legend>
          {EXPORT_CHOICES.map((c) => (
            <label key={c} className="flex items-center gap-2 text-sd-text">
              <input type="radio" name="export-data" value={c} checked={choice === c} onChange={() => setChoice(c)} className="h-3.5 w-3.5 accent-indigo-600" />
              {EXPORT_LABELS[c]}
            </label>
          ))}
        </fieldset>
        {error ? (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={exportNow} className={listToolButton}>
            Export
          </button>
          <button
            type="button"
            onClick={() => {
              setError("");
              if (menu.current) menu.current.open = false;
            }}
            className={listToolButton}
          >
            Cancel
          </button>
        </div>
      </div>
    </details>
  );
}
