"use client";

import { ChevronDown, CircleHelp } from "lucide-react";
import { useId, useState } from "react";

/**
 * Phase 361: a request template's help card, above the portal's new-request form: the guidance an
 * administrator wrote for the template, under its title. Open when the page loads; the title is a
 * button that collapses it and opens it again. Plain text (React escapes it; nothing is read as
 * markup), the body's line breaks kept. Whether it was collapsed is not remembered.
 */
export function TemplateHelpCard({ title, body }: { title: string; body: string }) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  return (
    <section data-help-card aria-label="Help for this form" className="mb-6 rounded-lg border border-sd-border bg-sd-canvas">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full items-center gap-2 rounded-lg px-4 py-2.5 text-left text-[0.9333rem] font-medium text-sd-title focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
        >
          <CircleHelp className="h-4 w-4 shrink-0 text-sd-muted" aria-hidden />
          <span className="min-w-0 flex-1 break-words">{title}</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-sd-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="whitespace-pre-line break-words border-t border-sd-border px-4 py-3 text-[0.8667rem] leading-5 text-sd-text">
        {body}
      </div>
    </section>
  );
}
