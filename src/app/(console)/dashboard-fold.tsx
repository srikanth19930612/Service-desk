"use client";

// Phase 406: the parts a donut folds into "Other", reachable from its legend. A button, not a
// <details>: the dashboard's live refresh waits while any <details> is open, and this list may
// stay open as long as the person likes. The list itself is drawn on the server and handed in
// (a part's link is built by a function, which cannot cross to the browser).
import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cx } from "@/components/ui";

export function FoldedParts({ count, chart, children }: { count: number; chart: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.8rem] font-semibold text-indigo-700 hover:underline"
      >
        {count} more
        {/* The name says which chart, for a person who hears the button without seeing where it is. */}
        <span className="sr-only"> under Other in {chart}</span>
        <ChevronDown className={cx("h-3.5 w-3.5 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div id={id} hidden={!open} className="w-full">
        {children}
      </div>
    </div>
  );
}
