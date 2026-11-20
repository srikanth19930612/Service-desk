"use client";

// Phase 218: the reference's "Search Views" box at the top of a list's view menu: it hides the
// views (built-in, favourite and custom) whose name does not hold what is typed. Phase 242: a
// section (data-view-section) none of whose views match goes with them, as in the reference.
import { useRef } from "react";

export function ViewMenuSearch() {
  const ref = useRef<HTMLInputElement>(null);
  const filter = (q: string) => {
    const menu = ref.current?.closest("[data-view-menu]");
    const words = q.trim().toLowerCase();
    menu?.querySelectorAll<HTMLElement>("[data-view-label]").forEach((el) => {
      el.hidden = Boolean(words) && !(el.dataset.viewLabel ?? "").toLowerCase().includes(words);
    });
    menu?.querySelectorAll<HTMLElement>("[data-view-section]").forEach((section) => {
      const rows = [...section.querySelectorAll<HTMLElement>("[data-view-label]")];
      section.hidden = Boolean(words) && !rows.some((row) => !row.hidden);
    });
  };
  return (
    <div className="px-1 pb-1">
      <input
        ref={ref}
        type="search"
        aria-label="Search views"
        placeholder="Search views"
        onChange={(e) => filter(e.target.value)}
        className="block h-[1.8rem] w-full rounded-md border border-sd-input bg-white px-2 text-[0.8125rem] text-sd-text placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
      />
    </div>
  );
}
