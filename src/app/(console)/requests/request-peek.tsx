"use client";

// Phase 436: a request slides over the list from the right, as the reference's records do. It opens
// from a row's Quick view, or from a press on an empty part of the row; the list stays in view and in
// use beside it, so another row can be pressed next. J and K (or the arrows at the top) go to the next
// and the previous row, Escape closes it and gives the focus back to the row. A click with Ctrl, or
// without scripts, opens the split view as before. The subject's own link still opens the full page.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { RequestPanel } from "./request-panel";

/** What a press on a row must not take over. */
const OWN_CLICK = "a, button, input, label, select, textarea, summary, dialog, [role=button]";

export function RequestPeek({ numbers, children }: { numbers: number[]; children: ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    const row = open === null ? null : list.current?.querySelector<HTMLElement>(`a[data-peek="${open}"]`);
    setOpen(null);
    row?.focus();
  }, [open]);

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

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target as Element;
    const eye = target.closest<HTMLElement>("a[data-peek]");
    if (eye) {
      e.preventDefault();
      setOpen(Number(eye.dataset.peek));
      return;
    }
    // An empty part of a row; not while words are being selected.
    if (target.closest(OWN_CLICK) || window.getSelection()?.toString()) return;
    const row = target.closest<HTMLElement>("tr[data-row]");
    // The cell with the tick box: a near miss there is not a wish to open the request.
    if (row && !target.closest("td")?.querySelector("input")) setOpen(Number(row.dataset.row));
  };

  return (
    <>
      <div ref={list} onClickCapture={onClick}>
        {children}
      </div>
      {open !== null ? <RequestPanel number={open} numbers={numbers} onShow={setOpen} onClose={close} /> : null}
    </>
  );
}
