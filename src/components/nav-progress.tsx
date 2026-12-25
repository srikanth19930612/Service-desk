"use client";

// Phase 436: a thin line at the top of the window while the next page is on its way, so a press on a
// link is always answered at once. (The pages have no loading screens: with one, an address that does
// not exist would answer 200 instead of 404.)
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { isDrillList, recordLink } from "@/lib/panel-links";

/** The line never stays longer than this, whatever became of the navigation. */
const GIVE_UP_MS = 10_000;

export function NavProgress() {
  const here = `${usePathname()}?${useSearchParams()}`;
  // The address the press was made on: once it has changed, the page has come.
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    const onClick = (e: globalThis.MouseEvent) => {
      // The app's own links take the click over from the browser; other links, downloads included, do not.
      if (!e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      // Links that open a panel or a pop-up on this page instead.
      if (!a || a.hasAttribute("data-peek")) return;
      const href = a.getAttribute("href") ?? "";
      if (a.closest("[data-drill-links]") && !a.hasAttribute("data-no-drill") && (isDrillList(href) || recordLink(href))) return;
      const to = new URL((a as HTMLAnchorElement).href);
      const now = window.location;
      if (to.origin !== now.origin || (to.pathname === now.pathname && to.search === now.search)) return;
      setFrom(`${now.pathname}?${new URLSearchParams(now.search)}`);
    };
    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, []);

  const waiting = from !== null && from === here;
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setFrom(null), GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [waiting, from]);

  return waiting ? <div aria-hidden data-nav-progress className="sd-progress pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px] bg-indigo-600" /> : null;
}
