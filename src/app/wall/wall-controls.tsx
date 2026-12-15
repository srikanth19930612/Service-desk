"use client";

// Phase 370: the wall screen's controls: how often it refreshes (kept in the address, so a TV's
// bookmark keeps it), full screen, and when the numbers were last read. A refresh reloads the
// page's data in place (no flash); while the tab is hidden it waits, and catches up when shown.
import { Maximize, Minimize, Moon, RefreshCw } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { REFRESH_CHOICES, type WallTheme } from "@/lib/wall";

export function WallControls({ refresh, theme, updatedAt, updatedLabel }: { refresh: number; theme: WallTheme; updatedAt: string; updatedLabel: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [full, setFull] = useState(false);
  const last = useRef(Date.parse(updatedAt));

  // Each new render from the server is a fresh reading.
  useEffect(() => {
    last.current = Date.parse(updatedAt);
  }, [updatedAt]);

  useEffect(() => {
    if (!refresh) return;
    const due = () => Date.now() - last.current >= refresh * 1000 - 500;
    const tick = () => {
      if (document.visibilityState === "visible" && due()) {
        last.current = Date.now();
        router.refresh();
      }
    };
    const timer = window.setInterval(tick, Math.min(refresh, 30) * 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, router]);

  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const choose = (seconds: number) => {
    const next = new URLSearchParams(params.toString());
    next.set("refresh", String(seconds));
    router.replace(`${pathname}?${next.toString()}`);
  };
  // Phase 383: dark screen on or off (off: the person's own theme), kept in the address.
  const toggleDark = () => {
    const next = new URLSearchParams(params.toString());
    if (theme === "dark") next.set("theme", "own");
    else next.delete("theme");
    const q = next.toString();
    router.replace(q ? `${pathname}?${q}` : pathname);
  };
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const button = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="text-sm text-white/75" aria-live="polite" data-testid="wall-updated">
        Updated {updatedLabel}
      </p>
      <label className="flex items-center gap-1.5 text-sm text-white/75">
        <RefreshCw className="h-4 w-4" aria-hidden />
        <span className="sr-only">Refresh</span>
        <select
          value={refresh}
          onChange={(e) => choose(Number(e.target.value))}
          aria-label="Refresh"
          className="h-9 rounded-lg border-0 bg-white/10 px-2 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 [&>option]:text-slate-900"
        >
          {REFRESH_CHOICES.map((c) => (
            <option key={c.seconds} value={c.seconds}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className={button} onClick={() => router.refresh()}>
        Refresh now
      </button>
      <button type="button" className={button} onClick={toggleDark} aria-pressed={theme === "dark"}>
        <Moon className="h-4 w-4" aria-hidden />
        Dark screen
      </button>
      <button type="button" className={button} onClick={toggleFull} aria-pressed={full}>
        {full ? <Minimize className="h-4 w-4" aria-hidden /> : <Maximize className="h-4 w-4" aria-hidden />}
        {full ? "Leave full screen" : "Full screen"}
      </button>
    </div>
  );
}
