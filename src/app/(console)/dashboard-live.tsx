"use client";

// Phase 386: Home's numbers update on their own. Once a minute, while the page is in view, the
// dashboard is drawn again on the server (router.refresh: the same queries, the same scope) and
// the new figures replace the old in place, keeping scroll and focus. It waits while a menu, the
// drill-down pop-up or a form is in use, and when the tab comes back into view after a minute
// away it updates at once. "Live updates" switches it off for the person (kept in this browser).
import { Pause, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

/** How often the dashboard is drawn again, in seconds. */
export const LIVE_SECONDS = 60;
const KEY = "sd.dashboard.live";
const CHANGED = "sd-dashboard-live";

/** The person's choice, kept in this browser (on unless switched off); the server draws it on. */
const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
};
const isOn = () => localStorage.getItem(KEY) !== "off";

/** Whether something on the page is in use, so redrawing now would get in the way. */
function busy() {
  if (document.querySelector("details[open], dialog[open]")) return true;
  const el = document.activeElement;
  return !!el && el.matches("input, textarea, select, [contenteditable='true']");
}

/**
 * `drawnAt` is when the server drew the page (ISO): each update draws it again, so it is the time
 * of the last update.
 */
export function LiveRefresh({ zone, drawnAt, seconds = LIVE_SECONDS }: { zone: string; drawnAt: string; seconds?: number }) {
  const router = useRouter();
  const on = useSyncExternalStore(subscribe, isOn, () => true);
  const last = useRef(0);

  const refresh = useCallback(() => {
    last.current = Date.now();
    router.refresh();
  }, [router]);

  useEffect(() => {
    last.current = Date.now();
  }, []);

  useEffect(() => {
    if (!on) return;
    const tick = () => {
      if (document.visibilityState !== "visible" || busy()) return;
      if (Date.now() - last.current >= seconds * 1000 - 500) refresh();
    };
    const timer = window.setInterval(tick, seconds * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [on, seconds, refresh]);

  const toggle = () => {
    const next = !on;
    localStorage.setItem(KEY, next ? "on" : "off");
    window.dispatchEvent(new Event(CHANGED));
    if (next) refresh();
  };

  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(new Date(drawnAt));
  return (
    <span data-live={on ? "on" : "off"} className="inline-flex items-center gap-1.5 text-[0.75rem] text-sd-muted">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        title={on ? `The numbers update every ${seconds === 60 ? "minute" : `${seconds} seconds`} while this page is in view. Select to pause.` : "Select to update the numbers on their own again."}
        className="inline-flex h-7 items-center gap-1 rounded-full bg-white px-2.5 font-semibold text-sd-text shadow-card hover:text-indigo-700"
      >
        {on ? <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-green-500 motion-reduce:animate-none" /> : null}
        {on ? <Pause className="h-3 w-3" aria-hidden /> : <Play className="h-3 w-3" aria-hidden />}
        Live updates
      </button>
      <span>Updated {time}</span>
    </span>
  );
}
