"use client";

import { Bell, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** True while the person is typing somewhere, so single-key shortcuts stay out of the way. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/**
 * Top-bar tools: global search and the "New" menu. Shortcuts: "/" jumps to search,
 * "n" opens the New menu, Escape closes it.
 */
export function HeaderTools({ createItems, query = "" }: { createItems: { href: string; label: string }[]; query?: string }) {
  const search = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
      } else if ((e.key === "n" || e.key === "N") && createItems.length) {
        e.preventDefault();
        setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [createItems.length]);

  // Focus the first entry when the menu opens, so arrow-free keyboard use works with Tab.
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLAnchorElement>("a")?.focus();
  }, [open]);

  return (
    <div className="flex items-center gap-1.5">
      <form action="/search" method="get" role="search" className="relative hidden sm:block">
        <label htmlFor="global-search" className="sr-only">
          Search everything
        </label>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          ref={search}
          id="global-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search  ( / )"
          maxLength={200}
          className="h-8 w-44 rounded border border-transparent bg-slate-100 pl-8 pr-2 text-[13px] text-slate-900 placeholder:text-slate-500 focus:w-64 focus:border-indigo-500 focus:bg-white focus:outline-none lg:w-52"
        />
      </form>
      <Link href="/search" className="flex h-8 w-8 items-center justify-center rounded text-slate-600 hover:bg-slate-100 sm:hidden" aria-label="Search">
        <Search className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
      </Link>
      {createItems.length ? (
        <div ref={menu} className="relative">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-haspopup="menu"
            title="New (N)"
            className="inline-flex h-8 items-center gap-1 rounded bg-indigo-600 px-3 text-[13px] font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="-ml-1 h-4 w-4" strokeWidth={2} aria-hidden />
            New
          </button>
          {open ? (
            <div role="menu" aria-label="Create new" className="absolute right-0 z-50 mt-1 w-56 rounded-md border border-sd-border bg-white py-1 shadow-lg">
              {createItems.map((i) => (
                <Link key={i.href} href={i.href} role="menuitem" onClick={() => setOpen(false)} className="block px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none">
                  {i.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The bell: unread count, linking to the notifications page. */
export function NotificationBell({ href, unread }: { href: string; unread: number }) {
  return (
    <Link href={href} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative flex h-8 w-8 items-center justify-center rounded text-slate-600 hover:bg-slate-100">
      <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
      {unread ? (
        <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 font-semibold text-white">{unread > 99 ? "99+" : unread}</span>
      ) : null}
    </Link>
  );
}
