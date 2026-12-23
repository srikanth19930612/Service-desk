"use client";

import { Bell, CircleHelp, Plus, Search, Settings, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { filterStart, SEARCH_FILTERS, SEARCH_HELP } from "@/lib/search-hints";
import { QuickIncident } from "./quick-incident";
import { cx } from "./ui";

/** Phase 405: the hint list under the search box, and its entries' ids (for aria-activedescendant). */
const HINTS_ID = "global-search-hints";
const FIRST_HINTS = SEARCH_FILTERS.filter((f) => !f.more);
const ALL_HINTS = [...FIRST_HINTS, ...SEARCH_FILTERS.filter((f) => f.more)];

/**
 * Phase 405: the module drop-down of a search form ("All modules", then the modules the person
 * may search). It is named "in" so the form works before the scripts load; with the scripts,
 * choosing every module sends nothing, so the address stays as it was before the picker existed.
 */
export function SearchModuleSelect({ modules, value = "", className }: { modules: { key: string; label: string }[]; value?: string; className?: string }) {
  return (
    <select
      name="in"
      aria-label="Look in"
      title="Look in"
      defaultValue={value}
      // Every module: no name, so the form leaves the field out.
      ref={(el) => {
        if (el) el.name = el.value ? "in" : "";
      }}
      onChange={(e) => {
        e.currentTarget.name = e.currentTarget.value ? "in" : "";
      }}
      className={className}
    >
      <option value="">All modules</option>
      {modules.map((m) => (
        <option key={m.key} value={m.key}>
          {m.label}
        </option>
      ))}
    </select>
  );
}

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
 *
 * Phase 405, when `modules` is given (the console; the portal's box stays as it was): a module
 * drop-down at the start of the box, and under the empty box the field filters it understands
 * ("Narrow down your search"). The arrow keys move through the hints and Enter writes the one
 * marked into the box; Enter with none marked searches, as before. The first Escape closes the
 * hints, the next one the box.
 */
export function HeaderTools({
  createItems,
  query = "",
  searchAction = "/search",
  quickIncident = null,
  modules,
}: {
  createItems: { href: string; label: string }[];
  query?: string;
  searchAction?: string;
  /** When Request settings turn Quick incident on: the sites to pick from. */
  quickIncident?: { sites: { value: string; label: string }[] } | null;
  /** Phase 405: the modules the person may search; turns on the module picker and the filter hints. */
  modules?: { key: string; label: string }[];
}) {
  const search = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(query !== "");
  const [quick, setQuick] = useState(false);
  const quickOn = Boolean(quickIncident);
  // Phase 405: the hints under the box; `marked` is the hint the arrow keys stand on (-1: none).
  const hintsOn = Boolean(modules);
  const [hints, setHints] = useState(false);
  const [marked, setMarked] = useState(-1);
  const [moreHints, setMoreHints] = useState(false);
  const [help, setHelp] = useState(false);
  const shownHints = moreHints ? ALL_HINTS : FIRST_HINTS;
  // The last entry of the short list is "More...", which opens the rest.
  const hintCount = shownHints.length + (moreHints ? 0 : 1);
  const closeHints = () => {
    setHints(false);
    setMarked(-1);
    setHelp(false);
  };
  const chooseHint = (i: number) => {
    const box = search.current;
    if (i >= shownHints.length) {
      // "More...": the mark moves to the first of the further filters.
      setMoreHints(true);
      setMarked(shownHints.length);
      box?.focus();
      return;
    }
    if (box) {
      const text = box.value;
      box.value = `${text && !/\s$/.test(text) ? `${text} ` : text}${filterStart(shownHints[i])}`;
      box.focus();
    }
    closeHints();
  };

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
        className={cx("group relative hidden min-w-0 items-center sm:flex md:mr-auto md:w-full", modules ? "md:max-w-[34rem]" : "md:max-w-[26rem]")}
        onFocus={() => setSearching(true)}
        onBlur={(e) => {
          // Focus moving to the module drop-down or a hint stays inside the form: the box stays open.
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          closeHints();
          if (!search.current?.value) setSearching(false);
        }}
      >
        {/* The magnifier, the box and its hints. Without a module picker this wrapper lays out as the form did. */}
        <div className={cx("relative flex min-w-0 items-center md:flex-1", modules ? "md:basis-40" : "")}>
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
            // With hints the box is a combobox that owns the list of filters under it (a role a
            // text box may take; a search box may not).
            type={hintsOn ? "text" : "search"}
            defaultValue={query}
            placeholder="Search  ( / )"
            maxLength={200}
            {...(hintsOn
              ? {
                  role: "combobox",
                  enterKeyHint: "search" as const,
                  "aria-expanded": hints,
                  "aria-controls": HINTS_ID,
                  "aria-autocomplete": "none" as const,
                  "aria-activedescendant": hints && marked >= 0 ? `${HINTS_ID}-${marked}` : undefined,
                  autoComplete: "off",
                }
              : {})}
            onFocus={(e) => {
              if (hintsOn && !e.currentTarget.value) setHints(true);
            }}
            onChange={(e) => {
              if (!hintsOn) return;
              // The hints are for an empty box; typing puts them away (the down arrow brings them back).
              setHints(e.currentTarget.value === "");
              setMarked(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // The first Escape closes the hints, the next one the box.
                if (hints) {
                  closeHints();
                  return;
                }
                setSearching(false);
                e.currentTarget.blur();
                return;
              }
              if (!hintsOn) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const down = e.key === "ArrowDown";
                if (!hints) {
                  setHints(true);
                  setMarked(down ? 0 : hintCount - 1);
                } else setMarked((m) => (down ? (m + 1) % hintCount : m <= 0 ? hintCount - 1 : m - 1));
              } else if (e.key === "Enter" && hints && marked >= 0) {
                // Enter with a hint marked writes it; with none it searches, as the form does.
                e.preventDefault();
                chooseHint(marked);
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
          {hintsOn && hints ? (
            <div
              data-search-hints
              className="absolute left-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-[0.875rem] border border-sd-border bg-white p-2 shadow-pop"
              onKeyDown={(e) => {
                // Escape on the help button: back to the box, hints closed.
                if (e.key !== "Escape") return;
                e.stopPropagation();
                // Focus first: an empty box opens the hints when it gets the focus.
                search.current?.focus();
                closeHints();
              }}
              // Pressing the panel's own text must not take the focus from the box, which would close it.
              onMouseDown={(e) => e.preventDefault()}
            >
              <div className="flex items-center gap-1 px-2 pb-1 pt-0.5">
                <p id={`${HINTS_ID}-title`} className="min-w-0 flex-1 text-[0.8125rem] font-semibold text-sd-title">
                  Narrow down your search
                </p>
                <button
                  type="button"
                  aria-label="How to search"
                  title="How to search"
                  aria-expanded={help}
                  onClick={() => setHelp((h) => !h)}
                  className="flex h-7 w-7 items-center justify-center rounded text-sd-muted hover:bg-slate-100 hover:text-sd-title"
                >
                  <CircleHelp className="h-4 w-4" aria-hidden />
                </button>
                {/* Mouse only: the keyboard closes the hints with Escape. */}
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label="Close the hints"
                  title="Close"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={closeHints}
                  className="flex h-7 w-7 items-center justify-center rounded text-sd-muted hover:bg-slate-100 hover:text-sd-title"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
              <ul id={HINTS_ID} role="listbox" aria-labelledby={`${HINTS_ID}-title`} className="text-[0.8125rem]">
                {shownHints.map((f, i) => (
                  <li
                    key={f.key}
                    id={`${HINTS_ID}-${i}`}
                    role="option"
                    // Read as it is written: "status: status name".
                    aria-label={`${f.prefix}: ${f.value}`}
                    aria-selected={i === marked}
                    // Keeps the caret in the box while a hint is pressed.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setMarked(i)}
                    onClick={() => chooseHint(i)}
                    className={cx("flex cursor-pointer items-baseline gap-2 rounded border px-2 py-1.5", i === marked ? "border-indigo-300 bg-indigo-50" : "border-transparent")}
                  >
                    <span className="font-medium text-sd-title">{f.prefix}</span>
                    <span className="text-sd-muted">{f.value}</span>
                  </li>
                ))}
                {moreHints ? null : (
                  <li
                    id={`${HINTS_ID}-${shownHints.length}`}
                    role="option"
                    aria-selected={marked === shownHints.length}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setMarked(shownHints.length)}
                    onClick={() => chooseHint(shownHints.length)}
                    className={cx("cursor-pointer rounded border px-2 py-1.5 text-right font-medium text-indigo-700", marked === shownHints.length ? "border-indigo-300 bg-indigo-50" : "border-transparent")}
                  >
                    More...
                  </li>
                )}
              </ul>
              {help ? (
                <div data-search-help className="mt-1 space-y-1.5 border-t border-sd-border px-2 pb-1 pt-2 text-[0.75rem] leading-snug text-sd-text">
                  {SEARCH_HELP.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        {/* After the box in the form, so the address reads q first; shown before it. It folds away
            with the box: always there on a wide screen, and on a narrower one while the box is in
            use, where it gives way rather than push the other tools of the bar aside. */}
        {modules ? (
          <SearchModuleSelect
            modules={modules}
            className={cx(
              "order-first mr-1.5 h-10 min-w-0 max-w-[9.5rem] shrink rounded-[0.875rem] border border-transparent bg-white px-2 text-[0.8125rem] font-medium text-sd-text shadow-card focus:border-indigo-400 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 xl:block",
              searching ? "block" : "hidden group-focus-within:block",
            )}
          />
        ) : null}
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
