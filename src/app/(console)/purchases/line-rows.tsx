"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { listToolButton } from "@/components/ui";
import { lineRowsFor, MAX_LINES_MESSAGE, PURCHASE_MAX_LINES, ROWS_DRAWN_FIELD } from "@/lib/purchases/line-rows";

type Opt = { value: string; label: string };

/** A line as the form shows it: the item picker's value and the text of each box. */
export type FormLine = { item: string; description: string; partNumber: string; quantity: string; unitPrice: string; taxRate: string; costCenterId: string; glCodeId: string };

const cell = "block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem]";

/**
 * Phase 277: the order form's lines table. A row for every line the order has, empty rows after
 * them, and Add line for one more (up to the most an order holds). The boxes keep what was typed
 * when a row is added and when a save is refused: only the number of rows is state.
 */
export function PurchaseLineRows({ lines, options }: { lines: FormLine[]; options: { product: Opt[]; service?: Opt[]; costCenter: Opt[]; glCode: Opt[] } }) {
  const [rows, setRows] = useState(() => lineRowsFor(lines.length));
  // Phase 320: rows removed with Remove, with what their boxes held (for Undo). A removed row stays
  // in the form, hidden and empty, so the save drops its line and the form still posts a row for
  // every line (Phase 277's check).
  const [removed, setRemoved] = useState<Map<number, string[]>>(() => new Map());
  const body = useRef<HTMLTableSectionElement>(null);
  const added = useRef(false);
  // Where the focus goes once a row is removed (its Undo) or put back (its Remove).
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNext.current) return;
    body.current?.querySelector<HTMLElement>(`[aria-label="${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  }, [removed]);
  const boxesOf = (i: number) => [...(body.current?.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[data-line-row="${i}"] input, [data-line-row="${i}"] select`) ?? [])];
  const remove = (i: number) => {
    const boxes = boxesOf(i);
    const kept = boxes.map((b) => b.value);
    for (const b of boxes) b.value = "";
    focusNext.current = `Undo removing line ${i + 1}`;
    setRemoved((m) => new Map(m).set(i, kept));
  };
  const undo = (i: number) => {
    const kept = removed.get(i) ?? [];
    const boxes = boxesOf(i);
    for (let k = 0; k < boxes.length; k++) boxes[k].value = kept[k] ?? "";
    focusNext.current = `Remove line ${i + 1}`;
    setRemoved((m) => {
      const next = new Map(m);
      next.delete(i);
      return next;
    });
  };
  // Phase 325: Move up and Move down swap what a row's boxes hold with the nearest row above or below
  // that is not removed, so the lines are saved in the new order (the save keeps the rows' order).
  const shown = Array.from({ length: rows }, (_, i) => i).filter((i) => !removed.has(i));
  const neighbour = (i: number, dir: -1 | 1) => (dir < 0 ? shown.filter((j) => j < i).at(-1) : shown.find((j) => j > i));
  const move = (i: number, dir: -1 | 1) => {
    const j = neighbour(i, dir);
    if (j === undefined) return;
    const a = boxesOf(i);
    const b = boxesOf(j);
    for (let k = 0; k < a.length; k++) [a[k].value, b[k].value] = [b[k].value, a[k].value];
    // The focus follows the line to its new place.
    const label = `Move line ${j + 1} ${dir < 0 ? "up" : "down"}`;
    const target = body.current?.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
    (target && !target.disabled ? target : body.current?.querySelector<HTMLElement>(`[name="line_desc_${j}"]`))?.focus();
  };
  // After Add line, the new row's first box takes the focus.
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    body.current?.querySelector<HTMLElement>(`[name="line_product_${rows - 1}"]`)?.focus();
  }, [rows]);
  const full = rows >= PURCHASE_MAX_LINES;
  return (
    <>
      {/* Phase 508: relative, so that the heading for screen readers alone scrolls with the table and does not widen a phone's page. */}
      <div className="relative overflow-x-auto rounded border border-sd-border bg-white">
        <table className="min-w-full text-[0.8667rem]">
          <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
            <tr>
              <th className="px-2 py-2">Product</th>
              <th className="px-2 py-2">Description</th>
              <th className="w-28 px-2 py-2">Part no.</th>
              <th className="w-24 px-2 py-2">Quantity</th>
              <th className="w-32 px-2 py-2">Unit price</th>
              <th className="w-24 px-2 py-2">Tax %</th>
              <th className="w-36 px-2 py-2">Cost centre</th>
              <th className="w-36 px-2 py-2">GL code</th>
              <th className="w-20 px-2 py-2">
                <span className="sr-only">Move or remove</span>
              </th>
            </tr>
          </thead>
          <tbody ref={body}>
            {Array.from({ length: rows }, (_, i) => {
              const l = lines[i];
              const gone = removed.has(i);
              return (
                <Fragment key={i}>
                {gone ? (
                  <tr data-line-removed={i}>
                    <td colSpan={9} className="px-2 py-1.5 text-xs text-slate-600">
                      Line {i + 1} is removed and goes when you save.{" "}
                      <button type="button" className="text-indigo-700 hover:underline" aria-label={`Undo removing line ${i + 1}`} onClick={() => undo(i)}>
                        Undo
                      </button>
                    </td>
                  </tr>
                ) : null}
                <tr data-line-row={i} hidden={gone}>
                  <td className="px-2 py-1">
                    <select name={`line_product_${i}`} aria-label={`Line ${i + 1} product`} defaultValue={l?.item ?? ""} className={cell}>
                      <option value="">— Not an asset —</option>
                      <optgroup label="Products">
                        {options.product.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </optgroup>
                      {options.service?.length ? (
                        <optgroup label="Services">
                          {options.service.map((p) => (
                            <option key={p.value} value={`service:${p.value}`}>
                              {p.label}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_desc_${i}`} aria-label={`Line ${i + 1} description`} defaultValue={l?.description ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_part_${i}`} aria-label={`Line ${i + 1} part number`} defaultValue={l?.partNumber ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_qty_${i}`} aria-label={`Line ${i + 1} quantity`} type="number" min={1} defaultValue={l?.quantity ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_price_${i}`} aria-label={`Line ${i + 1} unit price`} inputMode="decimal" defaultValue={l?.unitPrice ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <input name={`line_tax_${i}`} aria-label={`Line ${i + 1} tax rate`} inputMode="decimal" defaultValue={l?.taxRate ?? ""} className={cell} />
                  </td>
                  <td className="px-2 py-1">
                    <select name={`line_cc_${i}`} aria-label={`Line ${i + 1} cost centre`} defaultValue={l?.costCenterId ?? ""} className={cell}>
                      <option value="">— Same as the order —</option>
                      {options.costCenter.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1">
                    <select name={`line_gl_${i}`} aria-label={`Line ${i + 1} GL code`} defaultValue={l?.glCodeId ?? ""} className={cell}>
                      <option value="">— Same as the order —</option>
                      {options.glCode.map((g) => (
                        <option key={g.value} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-1 py-1 text-center">
                    {/* Phase 325: the lines in another order. */}
                    <button type="button" className="rounded px-1 py-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label={`Move line ${i + 1} up`} title="Move up" disabled={neighbour(i, -1) === undefined} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" className="rounded px-1 py-0.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label={`Move line ${i + 1} down`} title="Move down" disabled={neighbour(i, 1) === undefined} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    {/* Phase 320: the reference's delete beside each line. */}
                    <button type="button" className="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-red-700" aria-label={`Remove line ${i + 1}`} title="Remove this line" onClick={() => remove(i)}>
                      ✕
                    </button>
                  </td>
                </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {/* Says the page drew a row for every line, so "Save anyway" may replace them (see the action). */}
      <input type="hidden" name={ROWS_DRAWN_FIELD} value={rows} />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={full}
          aria-describedby="purchase-lines-full"
          className={listToolButton}
          onClick={() => {
            added.current = true;
            // One more row; an order already past the most it holds keeps every row it has.
            setRows((n) => (n >= PURCHASE_MAX_LINES ? n : n + 1));
          }}
        >
          Add line
        </button>
        <span id="purchase-lines-full" role="status" className="text-xs text-slate-500">
          {full ? MAX_LINES_MESSAGE : ""}
        </span>
      </div>
    </>
  );
}
