"use client";

import { useEffect } from "react";

/**
 * Phase 394: in a list that takes several choices, a click adds one or takes it off, without holding
 * Ctrl. With Ctrl, Cmd or Shift held the browser's own way still works, and so does the keyboard.
 * Mounted once by each shell. (The forms people use every day have tick lists instead: CheckList.)
 */
export function MultiSelectClicks() {
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const option = e.target;
      if (!(option instanceof HTMLOptionElement) || option.disabled) return;
      const select = option.closest("select");
      if (!select?.multiple || select.disabled) return;
      e.preventDefault();
      const top = select.scrollTop;
      option.selected = !option.selected;
      select.focus({ preventScroll: true });
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
      // Focusing or a re-render may scroll the list to its first choice.
      requestAnimationFrame(() => {
        select.scrollTop = top;
      });
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, []);
  return null;
}
