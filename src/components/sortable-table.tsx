"use client";

import { GripVertical } from "lucide-react";
import { useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { Card } from "@/components/ui";
import { moveTo, neighbourOf } from "@/lib/sortable";

export type SortableRow = {
  key: string;
  /** Named on the handle ("Move <label>") and in the announcement. */
  label: string;
  /** Stays where it is, with nothing above it (only at the top of the list). */
  locked?: boolean;
  cells: ReactNode[];
};

/**
 * A designer table whose rows are put in order by dragging their handle or with the arrow
 * keys on it. After a move every row's order input (`data-order`) is numbered from the top,
 * and the moved row takes the section and column (`select[data-group]`) of its new neighbour,
 * so what is saved is what is shown. The order numbers can still be typed (touch devices).
 */
export function SortableTable(props: { head: ReactNode[]; rows: SortableRow[] }) {
  // A new order from the server (after saving) starts the table afresh.
  return <Rows key={props.rows.map((r) => r.key).join("|")} {...props} />;
}

function Rows({ head, rows }: { head: ReactNode[]; rows: SortableRow[] }) {
  const [order, setOrder] = useState(() => rows.map((r) => r.key));
  const [said, setSaid] = useState("");
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const trs = useRef(new Map<string, HTMLTableRowElement>());
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const locked = rows.filter((r) => r.locked).length;

  // Moving a row in the page drops its focus: give it back to the handle used.
  useLayoutEffect(() => {
    if (focusKey) handles.current.get(focusKey)?.focus();
  }, [order, focusKey]);

  const move = (key: string, to: number) => {
    const next = moveTo(order, key, to, locked);
    if (next.join("|") === order.join("|")) return;
    // The section and column of the row it now sits by, where that is one of its own choices.
    const near = neighbourOf(next, key, locked);
    const row = trs.current.get(key);
    const other = near ? trs.current.get(near) : null;
    if (row && other) {
      for (const select of row.querySelectorAll<HTMLSelectElement>("select[data-group]")) {
        const theirs = other.querySelector<HTMLSelectElement>(`select[data-group="${select.dataset.group}"]`)?.value;
        if (theirs !== undefined && [...select.options].some((o) => o.value === theirs)) select.value = theirs;
      }
    }
    next.forEach((k, i) => {
      const input = trs.current.get(k)?.querySelector<HTMLInputElement>("input[data-order]");
      if (input) input.value = String(i + 1);
    });
    setOrder(next);
    setSaid(`${byKey.get(key)?.label} moved to place ${next.indexOf(key) + 1} of ${next.length}.`);
  };

  const onKey = (key: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    setFocusKey(key);
    move(key, order.indexOf(key) + (e.key === "ArrowUp" ? -1 : 1));
  };
  const onDragStart = (key: string) => (e: DragEvent<HTMLButtonElement>) => {
    e.dataTransfer.setData("text/plain", key);
    e.dataTransfer.effectAllowed = "move";
    const tr = trs.current.get(key);
    if (tr) e.dataTransfer.setDragImage(tr, 16, 16);
  };
  const onDrop = (target: string) => (e: DragEvent<HTMLTableRowElement>) => {
    const key = e.dataTransfer.getData("text/plain");
    if (!byKey.has(key) || key === target) return;
    e.preventDefault();
    setFocusKey(null);
    move(key, order.indexOf(target));
  };

  return (
    <Card className="overflow-x-auto">
      <table className="min-w-full text-[0.8667rem]">
        <thead className="border-b border-sd-border bg-sd-canvas text-left text-[0.8rem] font-semibold text-sd-muted">
          <tr>
            <th className="h-[2.6rem] w-8 border-r border-sd-border px-1">
              <span className="sr-only">Move</span>
            </th>
            {head.map((h, i) => (
              <th key={i} className="h-[2.6rem] border-r border-sd-border px-2.5 font-semibold last:border-r-0">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-sd-border [&>tr:hover]:bg-sd-canvas">
          {order.map((k) => {
            const row = byKey.get(k)!;
            return (
              <tr
                key={k}
                ref={(el) => {
                  if (el) trs.current.set(k, el);
                  else trs.current.delete(k);
                }}
                data-row={k}
                onDragOver={row.locked ? undefined : (e) => e.preventDefault()}
                onDrop={row.locked ? undefined : onDrop(k)}
              >
                <td className="w-8 px-1 text-center align-middle">
                  {row.locked ? null : (
                    <button
                      type="button"
                      draggable
                      ref={(el) => {
                        if (el) handles.current.set(k, el);
                        else handles.current.delete(k);
                      }}
                      onDragStart={onDragStart(k)}
                      onKeyDown={onKey(k)}
                      aria-label={`Move ${row.label}`}
                      title="Drag, or use the up and down arrow keys"
                      className="inline-flex h-7 w-6 cursor-grab items-center justify-center rounded text-sd-muted hover:bg-sd-canvas focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 active:cursor-grabbing"
                    >
                      <GripVertical className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </td>
                {row.cells.map((c, i) => (
                  <td key={i} className="px-2.5 py-1.5 align-middle">
                    {c}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </Card>
  );
}
