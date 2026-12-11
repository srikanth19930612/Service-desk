"use client";

// Phase 375: a group widget on a custom dashboard: several built-in widgets under one title, one
// shown at a time, chosen with tabs (the arrow keys move between them). The widgets are drawn on
// the server; without script every one of them shows.
import { Children, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "@/components/ui";

const noSubscribe = () => () => {};

export function GroupTabs({ title, labels, children }: { title: string; labels: string[]; children: ReactNode }) {
  const panels = Children.toArray(children);
  const [at, setAt] = useState(0);
  // Panels are hidden only once script runs, so a page without it still shows every widget.
  const ready = useSyncExternalStore(noSubscribe, () => true, () => false);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const choose = (i: number) => {
    const n = (i + labels.length) % labels.length;
    setAt(n);
    tabs.current[n]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") choose(at + 1);
    else if (e.key === "ArrowLeft") choose(at - 1);
    else if (e.key === "Home") choose(0);
    else if (e.key === "End") choose(labels.length - 1);
    else return;
    e.preventDefault();
  };
  return (
    <section aria-labelledby={`${id}-title`} className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={`${id}-title`} className="text-[1rem] font-extrabold tracking-[-0.01em] text-sd-title">
          {title}
        </h2>
        <div role="tablist" aria-label={title} onKeyDown={onKey} className="flex flex-wrap gap-1">
          {labels.map((label, i) => (
            <button
              key={label + i}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${i}`}
              aria-selected={i === at}
              aria-controls={`${id}-panel-${i}`}
              tabIndex={i === at ? 0 : -1}
              onClick={() => setAt(i)}
              className={cx(
                "rounded-full px-3 py-1 text-[0.75rem] font-semibold",
                i === at ? "bg-indigo-600 text-white" : "bg-white text-sd-muted shadow-card hover:text-indigo-700",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {panels.map((panel, i) => (
        <div key={i} role="tabpanel" id={`${id}-panel-${i}`} aria-labelledby={`${id}-tab-${i}`} hidden={ready && i !== at} className="flex-1">
          {panel}
        </div>
      ))}
    </section>
  );
}
