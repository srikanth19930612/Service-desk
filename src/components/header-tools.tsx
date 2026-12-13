"use client";

import { Bell, Plus, Search, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { QuickIncident } from "./quick-incident";
import { cx } from "./ui";

/** True while the person is typing somewhere, so single-key shortcuts stay out of the way. */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** A 32px icon button of the top bar (the colour is added by each button). */
/** The shape alone, for a button whose colours change (classes are joined, not merged: one background only). */
const iconButtonShape = "flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.75rem]";
const iconButton = `${iconButtonShape} bg-white shadow-card hover:text-sd-title`;

/**
 * Top-bar tools: global search and the "New" menu. On wide screens the search box is always
 * shown at the start of the bar; on narrow ones it is an icon that opens the box. The box
 * stays in the page so "/" can focus it. Shortcuts: "/" jumps to search, "n"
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
    <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2 md:ml-0 md:min-w-0 md:flex-1 md:shrink">
      {/* Open while anything inside has focus; it folds away again when left empty. */}
      <form
        action={searchAction}
        method="get"
        role="search"
        className="relative hidden min-w-0 items-center sm:flex md:mr-auto md:w-full md:max-w-[26rem]"
        onFocus={() => setSearching(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !search.current?.value) setSearching(false);
        }}
      >
        <button
          type="submit"
          title="Search"
          className={cx(iconButton, "text-sd-muted md:pointer-events-auto md:absolute md:left-1 md:z-10 md:h-8 md:w-9 md:bg-transparent md:shadow-none")}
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
            "h-10 rounded-[0.875rem] border bg-white text-[0.875rem] text-sd-title shadow-card transition-[width,opacity] duration-150 placeholder:text-sd-muted focus:outline-none focus:ring-4 focus:ring-indigo-500/15",
            // Wide screens: always open, with the magnifier inside its left edge.
            "md:ml-0 md:w-full md:border-transparent md:pl-10 md:pr-3 md:opacity-100 md:focus:border-indigo-400",
            searching
              ? "ml-1 w-64 border-sd-input px-2.5 opacity-100 focus:border-indigo-500"
              : // Without the scripts, reaching the box with Tab still opens it.
                "w-0 border-transparent px-0 opacity-0 focus:ml-1 focus:w-64 focus:border-indigo-500 focus:px-2.5 focus:opacity-100",
          )}
        />
      </form>
      <Link href={searchAction} className={cx(iconButton, "text-sd-muted sm:hidden")} aria-label="Search">
        <Search className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} aria-hidden />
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
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-[0.75rem] bg-indigo-600 px-3 text-[0.875rem] font-bold text-white shadow-[0_8px_18px_-8px_var(--color-indigo-500)] hover:bg-indigo-700 sm:px-4"
          >
            <Plus className="h-4 w-4" strokeWidth={2.6} aria-hidden />
            <span aria-hidden className="hidden sm:inline">
              New
            </span>
          </button>
          {open ? (
            <div role="menu" aria-label="Create new" className="absolute right-0 z-50 mt-2 w-60 rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
              {quickOn ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    setQuick(true);
                  }}
                  className="block w-full rounded-[0.625rem] px-3 py-2 text-left text-[0.8125rem] font-medium text-sd-text hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none"
                >
                  Quick incident (Alt+Q)
                </button>
              ) : null}
              {createItems.map((i) => (
                <Link key={i.href} href={i.href} role="menuitem" onClick={() => setOpen(false)} className="block rounded-[0.625rem] px-3 py-2 text-[0.8125rem] font-medium text-sd-text hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none">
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

/** The Setup gear (admins only). It is tinted while you are in Setup. */
export function SetupGear() {
  const pathname = usePathname();
  const current = pathname === "/admin" || pathname.startsWith("/admin/");
  return (
    <Link
      href="/admin"
      aria-label="Admin"
      title="Setup"
      aria-current={current ? "page" : undefined}
      className={cx(iconButtonShape, "relative", current ? "bg-indigo-600 text-white" : "bg-white text-sd-muted shadow-card hover:text-sd-title")}
    >
      <Settings className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** The bell: unread count, linking to the notifications page. */
export function NotificationBell({ href, unread }: { href: string; unread: number }) {
  return (
    <Link href={href} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={cx(iconButton, "relative text-sd-muted")}>
      <Bell className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} aria-hidden />
      {unread ? (
        <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full border-2 border-sd-surface bg-sd-coral px-1 text-center text-[0.625rem] leading-3 font-semibold text-white tabular-nums">{unread > 99 ? "99+" : unread}</span>
      ) : null}
    </Link>
  );
}
