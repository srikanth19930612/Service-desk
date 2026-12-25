"use client";

// Phase 436: a request slides over the list from the right, as the reference's records do. It opens
// from a row's Quick view, or from a press on an empty part of the row; the list stays in view and in
// use beside it, so another row can be pressed next. J and K (or the arrows at the top) go to the next
// and the previous row, Escape closes it and gives the focus back to the row. A click with Ctrl, or
// without scripts, opens the split view as before. The subject's own link still opens the full page.
import { ArrowDown, ArrowUp, Mail, Maximize2, Pencil, StickyNote, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import { cx } from "@/components/ui";
import { pickUp } from "./[number]/actions";
import { peekRequestAction, type Peek } from "./request-peek-action";

const tool = "inline-flex h-8 items-center gap-1.5 rounded-md border border-sd-input bg-white px-2.5 text-[0.8125rem] font-medium text-sd-text transition-colors hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50";
const icon = "inline-flex h-8 w-8 items-center justify-center rounded-md text-sd-muted transition-colors hover:bg-sd-canvas hover:text-indigo-700 disabled:opacity-40";

/** What a press on a row must not take over. */
const OWN_CLICK = "a, button, input, label, select, textarea, summary, dialog, [role=button]";

export function RequestPeek({ numbers, children }: { numbers: number[]; children: ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  // undefined while loading, null when the request is not theirs to see.
  const [peek, setPeek] = useState<Peek | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Only the last request asked for is shown, however the answers come in.
  const asked = useRef<number | null>(null);
  const router = useRouter();

  const load = useCallback((number: number) => {
    asked.current = number;
    start(async () => {
      const found = await peekRequestAction(number);
      if (asked.current === number) setPeek(found);
    });
  }, []);

  const show = useCallback(
    (number: number) => {
      setOpen(number);
      setPeek(undefined);
      setError(null);
      load(number);
    },
    [load],
  );

  const close = useCallback(() => {
    const row = open === null ? null : list.current?.querySelector<HTMLElement>(`a[data-peek="${open}"]`);
    asked.current = null;
    setOpen(null);
    row?.focus();
  }, [open]);

  const at = open === null ? -1 : numbers.indexOf(open);
  const next = at >= 0 && at < numbers.length - 1 ? numbers[at + 1] : null;
  const previous = at > 0 ? numbers[at - 1] : null;

  // The row on show is marked, also after the list redraws itself, and brought into view when stepping.
  useEffect(() => {
    if (open === null) return;
    const row = list.current?.querySelector(`tr[data-row="${open}"]`);
    row?.setAttribute("data-peeking", "");
    return () => row?.removeAttribute("data-peeking");
  });
  useEffect(() => {
    if (open !== null) list.current?.querySelector(`tr[data-row="${open}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const isOpen = open !== null;
  useEffect(() => {
    if (isOpen) panel.current?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], dialog[open], details[open]")) return;
      const to = e.key === "j" ? next : e.key === "k" ? previous : null;
      if (e.key === "Escape") close();
      else if (to !== null) show(to);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, next, previous, close, show]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target as Element;
    const eye = target.closest<HTMLElement>("a[data-peek]");
    if (eye) {
      e.preventDefault();
      show(Number(eye.dataset.peek));
      return;
    }
    // An empty part of a row; not while words are being selected.
    if (target.closest(OWN_CLICK) || window.getSelection()?.toString()) return;
    const row = target.closest<HTMLElement>("tr[data-row]");
    // The cell with the tick box: a near miss there is not a wish to open the request.
    if (row && !target.closest("td")?.querySelector("input")) show(Number(row.dataset.row));
  };

  const take = () => {
    if (!peek || open === null) return;
    const { id } = peek;
    const number = open;
    start(async () => {
      const r = await pickUp(id);
      // The person may have gone on to another request meanwhile: that one stays on show.
      if (asked.current === number) {
        setError(r?.error ?? null);
        load(number);
      }
      router.refresh();
    });
  };

  return (
    <>
      <div ref={list} onClickCapture={onClick}>
        {children}
      </div>
      {open !== null ? (
        <div
          ref={panel}
          role="dialog"
          aria-labelledby="peek-title"
          aria-busy={peek === undefined}
          tabIndex={-1}
          className="sd-slide-over fixed inset-0 z-[55] flex flex-col overflow-hidden bg-white shadow-pop outline-none md:inset-y-3 md:left-auto md:right-3 md:w-[min(44rem,62vw)] md:rounded-xl md:border md:border-sd-border"
        >
          <div className="flex h-14 shrink-0 items-center gap-1 border-b border-sd-border px-3">
            <button type="button" onClick={close} aria-label="Close" title="Close (Esc)" className={icon}>
              <X className="h-4 w-4" aria-hidden />
            </button>
            <span className="mx-1 h-5 w-px bg-sd-border" aria-hidden />
            <button type="button" onClick={() => previous !== null && show(previous)} disabled={previous === null} aria-label="Previous request" title="Previous (K)" className={icon}>
              <ArrowUp className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" onClick={() => next !== null && show(next)} disabled={next === null} aria-label="Next request" title="Next (J)" className={icon}>
              <ArrowDown className="h-4 w-4" aria-hidden />
            </button>
            {at >= 0 ? (
              <span className="px-1 text-[0.75rem] tabular-nums text-sd-muted">
                {at + 1} of {numbers.length}
              </span>
            ) : null}
            <Link href={`/requests/${open}`} className={cx(tool, "ml-auto")}>
              <Maximize2 className="h-3.5 w-3.5" aria-hidden />
              Open full page
            </Link>
          </div>
          {peek === undefined ? (
            <PeekSkeleton />
          ) : peek === null ? (
            <p id="peek-title" className="p-10 text-center text-[0.8667rem] text-sd-muted">
              That request is not available.
            </p>
          ) : (
            <>
              <div className="shrink-0 px-5 pt-4 md:px-6">
                <p className="font-mono text-[0.75rem] text-sd-ref">{peek.ref}</p>
                <h2 id="peek-title" className="mt-0.5 break-words text-[1.125rem] font-semibold leading-snug tracking-[-0.01em] text-sd-title">
                  {peek.subject}
                </h2>
                <div className="mt-3 flex flex-wrap gap-2 pb-4">
                  {peek.pickUp ? (
                    <button type="button" onClick={take} disabled={pending} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-[0.8125rem] font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
                      <UserPlus className="h-3.5 w-3.5" aria-hidden />
                      Pick up
                    </button>
                  ) : null}
                  <Link href={`/requests/${open}?compose=reply#composer`} className={tool}>
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                    Reply
                  </Link>
                  <Link href={`/requests/${open}?compose=note#composer`} className={tool}>
                    <StickyNote className="h-3.5 w-3.5" aria-hidden />
                    Add note
                  </Link>
                  <Link href={`/requests/${open}/edit`} className={tool}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                    Edit
                  </Link>
                </div>
                {error ? (
                  <p role="alert" className="mb-3 rounded-md bg-red-50 px-3 py-2 text-[0.8125rem] text-red-800">
                    {error}
                  </p>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-sd-border">{peek.body}</div>
            </>
          )}
        </div>
      ) : null}
    </>
  );
}

/** The panel's shape while the request is on its way. */
function PeekSkeleton() {
  const bar = "animate-pulse rounded bg-slate-100";
  return (
    <div role="status" className="space-y-5 p-6">
      <span id="peek-title" className="sr-only">
        Loading the request…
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
