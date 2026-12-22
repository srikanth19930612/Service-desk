"use client";

// Phase 402: keeps the request list, or an open request, up to date by itself. Every ten seconds,
// while the tab is in view, it asks the server for the page's mark (src/lib/requests/live.ts) and
// redraws the page in place only when that changed. It waits while someone is typing, a menu or
// dialog is open, or rows are ticked, and asks at once when the tab comes back into view.
//
// An open request is not redrawn while a form that carries the mark of what the person has seen
// (`seenField`) holds a change that is not saved. A redraw would bring a newer mark, so the save would
// replace a colleague's change without being asked about it (Phases 272, 303, 397), and the side panel
// would start its fields again, losing the choice. The page says that the request changed instead, and
// is redrawn once the change here is saved. Text in other forms (a reply) stays through a redraw.
//
// It stops an hour after the last key, click or movement: each question counts as use of the
// session, so a screen left alone would otherwise never be signed out for being idle.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { RICH_TEXT_EDITED } from "@/lib/rich-text/text";

const EVERY_MS = 10_000;
const IDLE_MS = 60 * 60_000;

/** Whether something on the page is in use, so redrawing now would get in the way. */
function busy() {
  // Menus (marked data-menu, as Phase 193 reads them) and dialogs; a section open by default is not one.
  if (document.querySelector("details[data-menu][open], dialog[open]")) return true;
  if (document.querySelector('input[type="checkbox"][name="ids"]:checked')) return true;
  const el = document.activeElement;
  return !!el && el.matches("input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable='true']");
}

/** `mark` is the one the server drew the page with; `requestId` for an open request, none for the list. */
export function LiveRequests({ mark, requestId, href, seenField }: { mark: string; requestId?: string; href?: string; seenField?: string }) {
  const router = useRouter();
  const drawn = useRef(mark);
  // The mark the page had when it was found to be behind; a redraw brings another and ends the notice.
  const [behind, setBehind] = useState<string | null>(null);
  useEffect(() => {
    drawn.current = mark;
  }, [mark]);

  useEffect(() => {
    let stopped = false;
    let asking = false;
    let lastUse = Date.now();
    // The controls changed here. A save draws its form's fields again (ActionForm), so those leave
    // the page; one that is still on it holds a change that is not saved.
    const changed = new Set<Element>();
    const unsaved = () => {
      for (const el of changed) if (!el.isConnected) changed.delete(el);
      return changed.size > 0;
    };
    const onChange = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (seenField && el.closest("form")?.querySelector(`input[type="hidden"][name="${seenField}"]`)) changed.add(el);
    };
    const url = requestId ? `/api/requests/live?request=${encodeURIComponent(requestId)}` : "/api/requests/live";
    const ask = async () => {
      if (asking || stopped || document.visibilityState !== "visible" || Date.now() - lastUse > IDLE_MS) return;
      if (busy() && !unsaved()) return;
      asking = true;
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        const { mark: now } = (await res.json()) as { mark?: string };
        if (stopped || typeof now !== "string" || now === drawn.current) return;
        if (unsaved()) setBehind(drawn.current);
        else if (!busy()) {
          drawn.current = now;
          router.refresh();
        }
      } catch {
        // Offline for a moment: the next turn asks again.
      } finally {
        asking = false;
      }
    };
    const onUse = () => {
      const wasIdle = Date.now() - lastUse > IDLE_MS;
      lastUse = Date.now();
      if (wasIdle) void ask();
    };
    const changes = ["input", "change", RICH_TEXT_EDITED];
    const uses = ["pointermove", "pointerdown", "keydown", "wheel"];
    for (const e of changes) document.addEventListener(e, onChange);
    for (const e of uses) window.addEventListener(e, onUse, { passive: true });
    document.addEventListener("visibilitychange", ask);
    const timer = window.setInterval(ask, EVERY_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      for (const e of changes) document.removeEventListener(e, onChange);
      for (const e of uses) window.removeEventListener(e, onUse);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [requestId, router, seenField]);

  if (behind === null || behind !== mark) return null;
  return (
    <p role="status" className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      This request changed after you opened it. The page waits for what you have not saved here.{" "}
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="font-medium underline">
          See it in a new tab
        </a>
      ) : null}
    </p>
  );
}
