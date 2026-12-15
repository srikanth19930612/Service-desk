"use client";

// Phase 359: the reading mask of My account's Accessibility options. A band across the page follows
// the pointer (and the keyboard's focus) and everything above and below it is dimmed, for reading
// line by line. The band takes no clicks and no typing: it is drawn over the page and nothing more.
// Escape hides it in this browser tab; a button at the bottom of the page brings it back.
import { useEffect, useRef, useSyncExternalStore } from "react";

const KEY = "sd-reading-mask-hidden";
/** What this tab last chose, for a browser that refuses session storage. */
let memory: boolean | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function isHidden() {
  if (memory !== null) return memory;
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function setHidden(hidden: boolean) {
  memory = hidden;
  try {
    if (hidden) sessionStorage.setItem(KEY, "1");
    else sessionStorage.removeItem(KEY);
  } catch {
    // Kept in memory only.
  }
  listeners.forEach((l) => l());
}

/** What Escape closes first when it is showing: a dialog, a drop-down menu, a list of suggestions. */
const ESCAPE_TAKEN = 'dialog[open], details[data-menu][open], [role="menu"], [role="listbox"], [role="dialog"]';
const escapeTaken = () => Array.from(document.querySelectorAll(ESCAPE_TAKEN)).some((el) => (typeof el.checkVisibility === "function" ? el.checkVisibility() : true));

/** Mounted by the root layout for a person who switched the reading mask on. */
export function ReadingMask() {
  const hidden = useSyncExternalStore(subscribe, isHidden, () => false);
  const band = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = band.current;
    if (!el || hidden) return;
    // The top layer keeps the band above modal dialogs too; a browser without it gets a fixed box.
    const topLayer = typeof el.showPopover === "function";
    let shown = false;
    const show = () => {
      shown = true;
      if (topLayer) el.showPopover();
      else el.style.display = "block";
    };
    // The band is centred on `y`, a distance from the top of the window. Nothing is drawn before the
    // first pointer move or focus: where the person is looking is not known until then.
    const place = (y: number) => {
      if (!shown) show();
      el.style.transform = `translateY(${Math.round(y - el.offsetHeight / 2)}px)`;
    };
    const onPointer = (e: PointerEvent) => place(e.clientY);
    // Keyboard focus moves the band too (a click's focus does not: the pointer already placed it).
    const onFocus = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof Element) || !target.matches(":focus-visible")) return;
      const box = target.getBoundingClientRect();
      if (box.height) place(box.top + box.height / 2);
    };
    // Escape hides the band, unless the page uses this Escape itself: a dialog, a menu or a list
    // that is showing when the key goes down (seen on the way down, before they close), or a
    // handler that marks the key as used (seen on the way up).
    let taken = false;
    const onKeyCapture = (e: KeyboardEvent) => {
      if (e.key === "Escape") taken = escapeTaken();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || taken || e.defaultPrevented) return;
      setHidden(true);
    };
    // A modal dialog opened later lands above the band: put the band on top again.
    const dialogs = new MutationObserver((changes) => {
      if (!shown || !topLayer) return;
      if (!changes.some((c) => c.target instanceof HTMLDialogElement && c.target.open)) return;
      el.hidePopover();
      el.showPopover();
    });
    dialogs.observe(document.body, { attributes: true, attributeFilter: ["open"], subtree: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    document.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", onKeyCapture, true);
    window.addEventListener("keydown", onKey);
    return () => {
      dialogs.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", onKeyCapture, true);
      window.removeEventListener("keydown", onKey);
      if (shown && topLayer && el.matches(":popover-open")) el.hidePopover();
      el.style.display = "";
    };
  }, [hidden]);

  return (
    <>
      <div ref={band} popover="manual" aria-hidden="true" data-reading-mask className="reading-mask" />
      {hidden ? (
        <button
          type="button"
          onClick={() => setHidden(false)}
          className="fixed bottom-3 left-1/2 z-40 -translate-x-1/2 rounded-full border border-sd-input bg-white px-3.5 py-1.5 text-[0.8125rem] font-semibold text-sd-text shadow-pop hover:bg-slate-50 print:hidden"
        >
          Show reading mask
        </button>
      ) : null}
    </>
  );
}
