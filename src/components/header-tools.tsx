"use client";

import { Bell, Search, Settings, SquarePlus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { QuickIncident } from "./quick-incident";
import { cx } from "./ui";

/** True while the person is typing somewhere, so single-key shortcuts stay out of the way. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** A 32px icon button of the top bar (the colour is added by each button). */
const iconButton = "flex h-[2.1333rem] w-[2.1333rem] shrink-0 items-center justify-center rounded hover:bg-slate-100";

/**
 * Top-bar tools: global search and the "New" menu. Search is an icon that opens the search
 * box; the box stays in the page so "/" can focus it. Shortcuts: "/" jumps to search, "n"
 * opens the New menu, Escape closes either. The search is a plain GET form to /search (the
 * portal passes its own search page), so it works before the scripts load: the magnifier is
 * its submit button (the scripts turn a click with nothing typed into "open the box"), and
 * the box also opens on focus through CSS alone.
 */
export function HeaderTools({
  createItems,
  query = "",
  searchAction = "/search",
  quickIncident = null,
}: {
  createItems: { href: string; label: string }[];
  query?: string;
  searchAction?: string;
  /** When Request settings turn Quick incident on: the sites to pick from. */
  quickIncident?: { sites: { value: string; label: string }[] } | null;
}) {
  const search = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(query !== "");
  const [quick, setQuick] = useState(false);
  const quickOn = Boolean(quickIncident);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      // Alt+Q opens Quick incident, as in the reference (e.code: Alt changes e.key on some keyboards).
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyQ" && quickOn) {
        e.preventDefault();
        setOpen(false);
        setQuick(true);
        return;
      }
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
  }, [createItems.length, quickOn]);

  // Focus the first entry when the menu opens, so arrow-free keyboard use works with Tab.
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLAnchorElement>("a")?.focus();
  }, [open]);

  return (
    <div className="flex items-center gap-1.5">
      {/* Open while anything inside has focus; it folds away again when left empty. */}
      <form
        action={searchAction}
        method="get"
        role="search"
        className="relative hidden items-center sm:flex"
        onFocus={() => setSearching(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !search.current?.value) setSearching(false);
        }}
      >
        <button
          type="submit"
          title="Search"
          className={cx(iconButton, "text-slate-600")}
          onClick={(e) => {
            // With something typed, the magnifier searches; otherwise it opens the box.
            if (search.current?.value.trim()) return;
            e.preventDefault();
            search.current?.focus();
          }}
        >
          <Search className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
        </button>
        <label htmlFor="global-search" className="sr-only">
          Search everything
        </label>
        <input
          ref={search}
          id="global-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search  ( / )"
          maxLength={200}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setSearching(false);
              e.currentTarget.blur();
            }
          }}
          className={cx(
            "h-[2.1333rem] rounded border bg-white text-[0.8667rem] text-slate-900 transition-[width,opacity] duration-150 placeholder:text-slate-500 focus:outline-none",
            searching
              ? "ml-1 w-64 border-sd-input px-2.5 opacity-100 focus:border-indigo-500"
              : // Without the scripts, reaching the box with Tab still opens it.
                "w-0 border-transparent px-0 opacity-0 focus:ml-1 focus:w-64 focus:border-indigo-500 focus:px-2.5 focus:opacity-100",
          )}
        />
      </form>
      <Link href={searchAction} className={cx(iconButton, "text-slate-600 sm:hidden")} aria-label="Search">
        <Search className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
      </Link>
      {createItems.length ? (
        <div ref={menu} className="relative">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-haspopup="menu"
            aria-label="New"
            title="New (N)"
            className={cx(iconButton, "text-slate-600")}
          >
            <SquarePlus className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
          </button>
          {open ? (
            <div role="menu" aria-label="Create new" className="absolute right-0 z-50 mt-1 w-56 rounded-md border border-sd-border bg-white py-1 shadow-lg">
              {quickOn ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    setQuick(true);
                  }}
                  className="block w-full px-3 py-1.5 text-left text-[0.8667rem] text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                >
                  Quick incident (Alt+Q)
                </button>
              ) : null}
              {createItems.map((i) => (
                <Link key={i.href} href={i.href} role="menuitem" onClick={() => setOpen(false)} className="block px-3 py-1.5 text-[0.8667rem] text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none">
                  {i.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {quickIncident ? <QuickIncident open={quick} onClose={() => setQuick(false)} sites={quickIncident.sites} /> : null}
    </div>
  );
}

/** The Setup gear (admins only). It is marked with a bar underneath while you are in Setup. */
export function SetupGear() {
  const pathname = usePathname();
  const current = pathname === "/admin" || pathname.startsWith("/admin/");
  return (
    <Link
      href="/admin"
      aria-label="Admin"
      title="Setup"
      aria-current={current ? "page" : undefined}
      className={cx(
        iconButton,
        "relative",
        current ? "text-indigo-600 after:absolute after:inset-x-1 after:-bottom-[6px] after:h-[2px] after:rounded-full after:bg-indigo-600" : "text-slate-600",
      )}
    >
      <Settings className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** The bell: unread count, linking to the notifications page. */
export function NotificationBell({ href, unread }: { href: string; unread: number }) {
  return (
    <Link href={href} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative flex h-8 w-8 items-center justify-center rounded text-slate-600 hover:bg-slate-100">
      <Bell className="h-[1.2rem] w-[1.2rem]" strokeWidth={1.75} aria-hidden />
      {unread ? (
        <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[0.6667rem] leading-4 font-semibold text-white">{unread > 99 ? "99+" : unread}</span>
      ) : null}
    </Link>
  );
}
