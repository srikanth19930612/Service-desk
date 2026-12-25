"use client";

// Phase 436, a component of its own since Phase 437: the panel a record slides over the page in, from
// the right. The page stays in view and in use beside it. J and K (or the arrows at the top) go to the
// next and the previous record of the list it was opened from; Escape closes it.
import { ArrowDown, ArrowUp, Maximize2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "@/components/ui";

export const slideTool = "inline-flex h-8 items-center gap-1.5 rounded-md border border-sd-input bg-white px-2.5 text-[0.8125rem] font-medium text-sd-text transition-colors hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50";
const icon = "inline-flex h-8 w-8 items-center justify-center rounded-md text-sd-muted transition-colors hover:bg-sd-canvas hover:text-indigo-700 disabled:opacity-40";

export function SlideOver({
  noun,
  at,
  of,
  onPrevious,
  onNext,
  onClose,
  href,
  busy,
  children,
}: {
  /** What it shows, for the arrows' names: "request", "task". */
  noun: string;
  /** Where the record stands in its list (from 0; -1 when it has left it) and how many there are. */
  at: number;
  of: number;
  onPrevious?: () => void;
  onNext?: () => void;
  onClose: () => void;
  /** The record's own page. */
  href: string;
  busy: boolean;
  /** Its heading must have the id "peek-title". */
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], details[open], :popover-open")) return;
      // A dialog on top of the panel has the keys; one the panel itself lies in does not take them.
      const dialog = t.closest("dialog[open]");
      if (dialog && !dialog.contains(panel.current)) return;
      const go = e.key === "Escape" ? onClose : e.key === "j" ? onNext : e.key === "k" ? onPrevious : undefined;
      if (!go) return;
      e.preventDefault();
      go();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onNext, onPrevious]);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-labelledby="peek-title"
      aria-busy={busy}
      tabIndex={-1}
      className="sd-slide-over fixed inset-0 z-[55] flex flex-col overflow-hidden bg-white shadow-pop outline-none md:inset-y-3 md:left-auto md:right-3 md:w-[min(44rem,62vw)] md:rounded-xl md:border md:border-sd-border"
    >
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-sd-border px-3">
        <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className={icon}>
          <X className="h-4 w-4" aria-hidden />
        </button>
        {of > 1 ? (
          <>
            <span className="mx-1 h-5 w-px bg-sd-border" aria-hidden />
            <button type="button" onClick={onPrevious} disabled={!onPrevious} aria-label={`Previous ${noun}`} title="Previous (K)" className={icon}>
              <ArrowUp className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" onClick={onNext} disabled={!onNext} aria-label={`Next ${noun}`} title="Next (J)" className={icon}>
              <ArrowDown className="h-4 w-4" aria-hidden />
            </button>
            {at >= 0 ? (
              <span className="px-1 text-[0.75rem] tabular-nums text-sd-muted">
                {at + 1} of {of}
              </span>
            ) : null}
          </>
        ) : null}
        <Link href={href} data-no-drill className={cx(slideTool, "ml-auto")}>
          <Maximize2 className="h-3.5 w-3.5" aria-hidden />
          Open full page
        </Link>
      </div>
      {children}
    </div>
  );
}

/** The panel's shape while the record is on its way. */
export function SlideSkeleton({ noun }: { noun: string }) {
  const bar = "animate-pulse rounded bg-slate-100";
  return (
    <div role="status" className="space-y-5 p-6">
      <span id="peek-title" className="sr-only">
        Loading the {noun}…
      </span>
      <div aria-hidden className="space-y-2">
        <div className={cx(bar, "h-3 w-24")} />
        <div className={cx(bar, "h-5 w-3/4")} />
      </div>
      <div aria-hidden className="grid grid-cols-2 gap-4">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <div className={cx(bar, "h-3 w-16")} />
            <div className={cx(bar, "h-4 w-32")} />
          </div>
        ))}
      </div>
      <div aria-hidden className={cx(bar, "h-24 w-full")} />
    </div>
  );
}

/** The record's reference and title at the top of the panel, with its buttons under them. */
export function SlideHead({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <div className="shrink-0 px-5 pt-4 md:px-6">
      <p className="font-mono text-[0.75rem] text-sd-ref">{kicker}</p>
      <h2 id="peek-title" className="mt-0.5 break-words text-[1.125rem] font-semibold leading-snug tracking-[-0.01em] text-sd-title">
        {title}
      </h2>
      {children}
    </div>
  );
}
