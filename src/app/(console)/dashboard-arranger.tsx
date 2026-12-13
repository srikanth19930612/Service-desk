"use client";

// Phase 368: arranging a dashboard on the dashboard itself. Each widget gets a handle that is
// dragged to another widget's place, or moved with the arrow keys (Home and End for the first and
// last place); buttons move it earlier or later, switch it between half and full width and remove
// it, and a hidden widget is added back from a list. Nothing is stored until "Save layout": the
// layout goes to the server as JSON and is read there like any stored layout.
import { ChevronDown, ChevronUp, GripVertical, Maximize2, Minimize2, Plus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, cx } from "@/components/ui";
import { moveTo } from "@/lib/sortable";

export type ArrangeWidget = { key: string; label: string; size: "half" | "full" };

const iconButton =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-sd-muted hover:bg-white hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 disabled:pointer-events-none disabled:opacity-40";

export function DashboardArranger({
  layout,
  widgets,
  nodes,
  action,
  hidden,
  cancelHref,
  title = "Arrange the widgets",
}: {
  /** The layout as it is now, in order. */
  layout: ArrangeWidget[];
  /** Every widget the dashboard offers (for adding back what is hidden). */
  widgets: ArrangeWidget[];
  /** Each widget's content, shown as it will look (links do not respond while arranging). */
  nodes: Record<string, ReactNode>;
  /** The server action that stores the layout (reads `layout`, plus the hidden fields). */
  action: (form: FormData) => void | Promise<void>;
  hidden: Record<string, string>;
  cancelHref: string;
  title?: string;
}) {
  const label = new Map(widgets.map((w) => [w.key, w.label]));
  const [order, setOrder] = useState(() => layout.map((w) => w.key));
  const [size, setSize] = useState<Record<string, "half" | "full">>(() => Object.fromEntries([...widgets, ...layout].map((w) => [w.key, w.size])));
  const [said, setSaid] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [adding, setAdding] = useState("");
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const picker = useRef<HTMLSelectElement>(null);
  const missing = widgets.filter((w) => !order.includes(w.key));

  // A widget chosen before the page finished loading (a slow connection, a long dashboard) is
  // still in the list when the arranger takes over: keep it, so Add works at once.
  // `data-ready` marks the arranger as live (a click before that does nothing).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (picker.current?.value) setAdding(picker.current.value);
    setReady(true);
  }, []);

  // Moving a widget re-renders the grid and drops the focus: give it back to the handle used.
  useLayoutEffect(() => {
    if (focusKey) handles.current.get(focusKey)?.focus();
  }, [order, focusKey]);

  const move = (key: string, to: number, focus = true) => {
    const next = moveTo(order, key, to);
    if (next.join("|") === order.join("|")) return;
    setFocusKey(focus ? key : null);
    setOrder(next);
    setSaid(`${label.get(key)} moved to place ${next.indexOf(key) + 1} of ${next.length}.`);
  };
  const onKey = (key: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const at = order.indexOf(key);
    const to = e.key === "ArrowUp" || e.key === "ArrowLeft" ? at - 1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? at + 1 : e.key === "Home" ? 0 : e.key === "End" ? order.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    move(key, to);
  };
  const onDragStart = (key: string) => (e: DragEvent<HTMLButtonElement>) => {
    e.dataTransfer.setData("text/plain", key);
    e.dataTransfer.effectAllowed = "move";
    const card = e.currentTarget.closest("[data-widget]");
    if (card instanceof HTMLElement) e.dataTransfer.setDragImage(card, 24, 24);
  };
  const onDrop = (target: string) => (e: DragEvent<HTMLDivElement>) => {
    setOver(null);
    const key = e.dataTransfer.getData("text/plain");
    if (!order.includes(key) || key === target) return;
    e.preventDefault();
    move(key, order.indexOf(target), false);
  };
  const toggleSize = (key: string) => {
    const next = size[key] === "full" ? "half" : "full";
    setSize({ ...size, [key]: next });
    setSaid(`${label.get(key)} is now ${next === "full" ? "full width" : "half width"}.`);
  };
  const remove = (key: string) => {
    const at = order.indexOf(key);
    const next = order.filter((k) => k !== key);
    setOrder(next);
    // The focus goes to the widget that took its place (or the one before), not to the page's top.
    setFocusKey(next[Math.min(at, next.length - 1)] ?? null);
    setSaid(`${label.get(key)} removed. It can be added back below.`);
  };
  const add = () => {
    if (!adding || order.includes(adding)) return;
    setOrder([...order, adding]);
    setFocusKey(adding);
    setSaid(`${label.get(adding)} added at the end.`);
    setAdding("");
  };

  const value = JSON.stringify(order.map((key) => ({ key, size: size[key] ?? "half" })));
  return (
    <form action={action} aria-label={title} data-ready={ready ? "true" : undefined}>
      {Object.entries(hidden).map(([name, v]) => (
        <input key={name} type="hidden" name={name} value={v} />
      ))}
      <input type="hidden" name="layout" value={value} />
      <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-3 rounded-[0.875rem] border border-indigo-200 bg-indigo-50/95 px-4 py-3 shadow-card backdrop-blur">
        <div className="min-w-0 flex-1">
          <h2 className="text-[0.9375rem] font-bold text-sd-title">{title}</h2>
          <p className="text-[0.8125rem] text-sd-muted">Drag a widget by its handle, or focus the handle and use the arrow keys. Nothing is kept until you save.</p>
        </div>
        <Link href={cancelHref} className="inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-sd-text hover:bg-white">
          Cancel
        </Link>
        <Button type="submit">Save layout</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {order.map((key, i) => {
          const name = label.get(key) ?? key;
          const full = size[key] === "full";
          return (
            <div
              key={key}
              data-widget={key}
              className={cx("rounded-[1rem] border-2 border-dashed p-2 transition-colors", full && "lg:col-span-2", over === key ? "border-indigo-500 bg-indigo-50" : "border-indigo-200")}
              onDragOver={(e) => {
                e.preventDefault();
                if (over !== key) setOver(key);
              }}
              onDragLeave={() => setOver((o) => (o === key ? null : o))}
              onDrop={onDrop(key)}
            >
              <div className="mb-2 flex items-center gap-1 rounded-lg bg-indigo-50 px-1 py-1">
                <button
                  type="button"
                  draggable
                  ref={(el) => {
                    if (el) handles.current.set(key, el);
                    else handles.current.delete(key);
                  }}
                  onDragStart={onDragStart(key)}
                  onKeyDown={onKey(key)}
                  aria-label={`Move ${name}`}
                  aria-describedby="arrange-help"
                  title="Drag, or use the arrow keys"
                  className={cx(iconButton, "cursor-grab active:cursor-grabbing")}
                >
                  <GripVertical className="h-4 w-4" aria-hidden />
                </button>
                <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold text-sd-title">{name}</span>
                <span className="mr-1 text-xs text-sd-muted">
                  {i + 1} of {order.length}
                </span>
                <button type="button" className={iconButton} onClick={() => move(key, i - 1)} disabled={i === 0} aria-label={`Move ${name} earlier`} title="Earlier">
                  <ChevronUp className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" className={iconButton} onClick={() => move(key, i + 1)} disabled={i === order.length - 1} aria-label={`Move ${name} later`} title="Later">
                  <ChevronDown className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" className={iconButton} onClick={() => toggleSize(key)} aria-label={`Full width: ${name}`} aria-pressed={full} title={full ? "Half width" : "Full width"}>
                  {full ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
                </button>
                <button
                  type="button"
                  className={cx(iconButton, "hover:text-red-700")}
                  onClick={() => remove(key)}
                  disabled={order.length === 1}
                  aria-label={`Remove ${name}`}
                  title={order.length === 1 ? "A dashboard keeps at least one widget" : "Remove"}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
              {/* The widget as it will look; its links and menus wait until arranging is done. An inert
                  element takes no drop, so a clear layer over it does, for the whole card. */}
              <div className="relative">
                <div inert className="select-none opacity-90">
                  {nodes[key] ?? <p className="rounded-xl bg-white p-6 text-sm text-sd-muted shadow-card">{name}</p>}
                </div>
                <div aria-hidden className="absolute inset-0" />
              </div>
            </div>
          );
        })}
      </div>
      {missing.length ? (
        <div className="mt-4 flex flex-wrap items-end gap-2 rounded-[0.875rem] bg-white p-4 shadow-card">
          <label className="text-[0.8125rem] text-sd-muted">
            <span className="mb-1 block">Add a widget</span>
            <select ref={picker} value={adding} onChange={(e) => setAdding(e.target.value)} className="h-9 rounded-md border border-sd-input bg-white px-2 text-sm text-sd-text">
              <option value="">Choose a widget</option>
              {missing.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" variant="ghost" onClick={add} disabled={!adding}>
            <Plus className="h-4 w-4" aria-hidden />
            Add
          </Button>
        </div>
      ) : null}
      <p id="arrange-help" className="sr-only">
        Use the arrow keys to move the widget, Home and End for the first and last place.
      </p>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </form>
  );
}
