import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import type { FormState } from "@/lib/form";

export type BoardCard = { id: string; ref: string; title: string; href: string; meta?: string; color?: string | null; colorLabel?: string; /** The "Move to" choice's name when the ref is not unique. */ moveLabel?: string };
export type BoardColumn = { key: string; label: string; count: number; cards: BoardCard[]; moreHref?: string; color?: string | null };

/**
 * A board of cards in columns (problems by status, changes by stage). When `move` is given,
 * each card has a "Move to" choice that posts to it; the server action applies the module's
 * own rules. Without it the board is read-only.
 */
export function RecordBoard({
  columns,
  label,
  move,
}: {
  columns: BoardColumn[];
  label: string;
  move?: { action: (cardId: string) => (state: FormState, formData: FormData) => Promise<FormState>; options: { value: string; label: string }[] };
}) {
  return (
    <div className="overflow-x-auto pb-2" role="group" aria-label={label}>
      <div className="flex min-w-max gap-3">
        {columns.map((col) => (
          <section key={col.key} className="w-72 shrink-0 rounded-lg border border-slate-200 bg-slate-100/60" aria-label={`${col.label}: ${col.count}`}>
            <header className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">
              <span className="flex items-center gap-1.5">
                {col.color ? <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: col.color }} /> : null}
                {col.label}
              </span>
              <span className="tabular-nums text-slate-500">{col.count}</span>
            </header>
            <ul className="space-y-2 px-2 pb-2">
              {col.cards.map((c) => (
                <li
                  key={c.id}
                  className="rounded-md border border-slate-200 bg-white p-2 text-sm shadow-sm"
                  style={c.color ? { boxShadow: `inset 3px 0 0 ${c.color}` } : undefined}
                  title={c.colorLabel}
                >
                  <div className="text-xs text-slate-500">{c.ref}</div>
                  <Link href={c.href} className="mt-0.5 block font-medium text-indigo-700 hover:underline">
                    {c.title}
                  </Link>
                  {c.meta ? <div className="mt-1 text-xs text-slate-500">{c.meta}</div> : null}
                  {move ? (
                    <ActionForm action={move.action(c.id)} hideSubmit className="mt-2">
                      <div className="flex gap-1">
                        <select name="value" defaultValue="" aria-label={c.moveLabel ?? `Move ${c.ref} to`} className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1 py-0.5 text-xs">
                          <option value="" disabled>
                            Move to…
                          </option>
                          {move.options
                            .filter((o) => o.value !== col.key)
                            .map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                        </select>
                        <button className="rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50">Move</button>
                      </div>
                    </ActionForm>
                  ) : null}
                </li>
              ))}
            </ul>
            {col.moreHref && col.count > col.cards.length ? (
              <Link href={col.moreHref} className="block px-3 pb-2 text-xs text-indigo-700 hover:underline">
                See all {col.count} in the list
              </Link>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
