"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const MENU = "details[data-menu]";

/** The drop-down menus that are open now. */
const openMenus = () => Array.from(document.querySelectorAll<HTMLDetailsElement>(`${MENU}[open]`));

/** The menu's button: the <summary> of its <details>. */
const buttonOf = (menu: HTMLDetailsElement) => menu.querySelector<HTMLElement>(":scope > summary");

/**
 * Makes the console's drop-down menus, the <details data-menu="…"> elements of the screen kit
 * (view selector, New-from-template caret, Actions) and of the pages, behave like menus:
 * - choosing a link in one closes it;
 * - Escape closes the menu holding focus (or every open one) and returns focus to its button;
 * - a press outside a menu closes it, and opening one closes the others;
 * - a navigation closes them all. A navigation that only changes the search parameters keeps
 *   the page's DOM, so the `open` the browser set would otherwise survive it.
 * Buttons and forms inside a menu leave it open, so their result messages stay readable.
 * Renders nothing; mounted once by the console layout.
 */
export function MenuCloser() {
  useEffect(() => {
    // Capture phase: runs before the link's own handler, and also when that stops propagation.
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!link) return;
      for (let menu = link.closest<HTMLDetailsElement>(MENU); menu; menu = menu.parentElement?.closest<HTMLDetailsElement>(MENU) ?? null) menu.open = false;
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      for (const menu of openMenus()) if (!target || !menu.contains(target)) menu.open = false;
    };
    // On window, after the page's own handlers: an Escape they used (a combobox closing its
    // list, a select putting its choice back) is marked defaultPrevented and left alone.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const open = openMenus();
      if (!open.length) return;
      const holder = e.target instanceof Element ? e.target.closest<HTMLDetailsElement>(`${MENU}[open]`) : null;
      for (const menu of holder ? [holder] : open) menu.open = false;
      // Focus goes back to the menu's button, unless it was somewhere else on the page.
      const active = document.activeElement;
      const back = holder ?? (!active || active === document.body ? open[open.length - 1] : null);
      if (back) buttonOf(back)?.focus();
    };
    // "toggle" does not bubble, so it is caught on the way down.
    const onToggle = (e: Event) => {
      const opened = e.target;
      if (!(opened instanceof HTMLDetailsElement) || !opened.open || !opened.matches(MENU)) return;
      for (const menu of openMenus()) if (menu !== opened && !menu.contains(opened) && !opened.contains(menu)) menu.open = false;
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("toggle", onToggle, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("toggle", onToggle, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Any navigation closes every menu. The first render is the page load, not a navigation.
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const where = `${pathname}?${query}`;
  const last = useRef(where);
  useEffect(() => {
    if (last.current === where) return;
    last.current = where;
    for (const menu of openMenus()) menu.open = false;
  }, [where]);

  return null;
}
