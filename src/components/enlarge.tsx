"use client";

// Phase 437: a widget on its own, as wide as the window and as high as its content: the card itself moves to the browser's top
// layer (a popover), so its charts, links and menus go on working. Escape, a press outside it or the
// same button puts it back; its place in the grid keeps its height meanwhile.
import { Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function Enlarge({ title }: { title: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const [on, setOn] = useState(false);
  const cardOf = () => button.current?.closest<HTMLElement>("[data-widget-card]") ?? null;

  useEffect(() => {
    const card = cardOf();
    if (!card) return;
    const onToggle = (e: Event) => {
      // Menus inside the card are not popovers, but anything that is one must not count.
      if (e.target !== card) return;
      const open = (e as ToggleEvent).newState === "open";
      setOn(open);
      if (!open) {
        card.removeAttribute("popover");
        if (card.parentElement) card.parentElement.style.minHeight = "";
      }
    };
    card.addEventListener("toggle", onToggle);
    return () => card.removeEventListener("toggle", onToggle);
  }, []);

  const toggle = () => {
    const card = cardOf();
    if (!card) return;
    if (card.matches(":popover-open")) {
      card.hidePopover();
      return;
    }
    if (card.parentElement) card.parentElement.style.minHeight = `${card.offsetHeight}px`;
    card.setAttribute("popover", "auto");
    card.showPopover();
    button.current?.focus({ preventScroll: true });
  };

  const Icon = on ? Minimize2 : Maximize2;
  return (
    <button
      ref={button}
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={`Enlarge: ${title}`}
      title={on ? "Back to its place (Esc)" : "Enlarge"}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-sd-title"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}
