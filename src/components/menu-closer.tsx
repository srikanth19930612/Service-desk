"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const MENU = "details[data-menu]";

/** The drop-down menus that are open now. */
const openMenus = () => Array.from(document.querySelectorAll<HTMLDetailsElement>(`${MENU}[open]`));

/** Phase 392: how close to the window's edge a panel may come. */
const EDGE = 8;

/**
 * The left edge a panel keeps to: the window's, or that of the page beside the module menu, which
 * lies over the page's panels. A drop-down of the menu itself, or one under the menu a phone opens
 * over the page, keeps to the window's.
 */
function leftEdge(details: HTMLDetailsElement) {
  const menu = document.getElementById("module-menu");
  if (!menu || menu.contains(details)) return EDGE;
  const { right } = menu.getBoundingClientRect();
  return right > 0 && details.getBoundingClientRect().left >= right ? right + EDGE : EDGE;
}

/**
 * Phase 392: keeps the panel of an open drop-down inside the window, moving it sideways as far as
 * needed (a panel opens from its button's left or right edge, which on a phone is often too near
 * the other side). Panels that are not laid over the page are left alone.
 */
function keepInWindow(details: HTMLDetailsElement) {
  for (const panel of details.children) {
    if (!(panel instanceof HTMLElement) || panel.tagName === "SUMMARY") continue;
    const style = getComputedStyle(panel);
    if (style.position !== "absolute") continue;
    panel.style.removeProperty("translate");
    panel.style.removeProperty("max-width");
    const width = document.documentElement.clientWidth;
    const start = leftEdge(details);
    if (panel.getBoundingClientRect().width > width - EDGE - start) panel.style.maxWidth = `${width - EDGE - start}px`;
    const { left, right } = panel.getBoundingClientRect();
    const shift = Math.max(start - left, Math.min(0, width - EDGE - right));
    if (Math.abs(shift) >= 1) panel.style.translate = `${Math.round(shift)}px 0`;
  }
}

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
 * Phase 392: the panel of any <details>, menu or not, opens inside the window.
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
      if (!(opened instanceof HTMLDetailsElement) || !opened.open) return;
      keepInWindow(opened);
      // Some menus draw their panel only once they are open (the export menu): place it when it comes.
      late.observe(opened, { childList: true });
      if (!opened.matches(MENU)) return;
      for (const menu of openMenus()) if (menu !== opened && !menu.contains(opened) && !opened.contains(menu)) menu.open = false;
    };
    const late = new MutationObserver((changes) => {
      for (const c of changes) if (c.target instanceof HTMLDetailsElement && c.target.open) keepInWindow(c.target);
    });
    const onResize = () => document.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(keepInWindow);
    window.addEventListener("resize", onResize);
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("toggle", onToggle, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      late.disconnect();
      window.removeEventListener("resize", onResize);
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
