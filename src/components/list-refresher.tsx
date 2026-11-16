"use client";

// Phase 193: reloads a list's data every so many minutes while it is open (the reference's Table
// settings "Refresh frequency"). It fetches the page's server data again in place, so the scroll
// position, the address and what was typed stay. A refresh that comes due while a menu is open,
// rows are ticked or someone is typing waits and tries again shortly; in a background tab it waits
// until the tab is looked at again.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { refreshWaits, type PageState } from "@/lib/list-refresh";

/** How soon a refresh that had to wait tries again. */
const RETRY_MS = 15_000;

const FIELD_TYPES_NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset", "image", "file", "color", "range"]);

function pageState(): PageState {
  const active = document.activeElement;
  const typing =
    (active instanceof HTMLInputElement && !FIELD_TYPES_NOT_TYPED.has(active.type)) ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    (active instanceof HTMLElement && active.isContentEditable);
  return {
    hidden: document.visibilityState === "hidden",
    menuOpen: document.querySelector("details[data-menu][open]") !== null,
    // The lists tick rows for their bulk actions with checkboxes named "ids".
    selected: document.querySelector('input[type="checkbox"][name="ids"]:checked') !== null,
    typing,
  };
}

export function ListRefresher({ minutes }: { minutes: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!(minutes > 0)) return;
    const every = minutes * 60_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waitingForTab = false;
    const due = () => {
      timer = undefined;
      const state = pageState();
      if (state.hidden) {
        waitingForTab = true;
        return;
      }
      if (refreshWaits(state)) {
        timer = setTimeout(due, RETRY_MS);
        return;
      }
      router.refresh();
      timer = setTimeout(due, every);
    };
    const onVisibility = () => {
      if (!waitingForTab || document.visibilityState === "hidden") return;
      waitingForTab = false;
      due();
    };
    timer = setTimeout(due, every);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [minutes, router]);
  return null;
}
