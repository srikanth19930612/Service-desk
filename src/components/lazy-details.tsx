"use client";

import { useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

/**
 * Phase 236: a disclosure whose contents exist only while it is open, so closed ones add nothing
 * hidden to the page. The summary may read differently once open ("View full details" / "Hide full
 * details").
 */
export function LazyDetails({ summary, openSummary, children, className, summaryClassName, name }: { summary: ReactNode; openSummary?: ReactNode; children: ReactNode; className?: string; summaryClassName?: string; name?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details data-lazy={name} className={className} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={cx("cursor-pointer list-none [&::-webkit-details-marker]:hidden", summaryClassName)}>{open && openSummary ? openSummary : summary}</summary>
      {open ? children : null}
    </details>
  );
}
