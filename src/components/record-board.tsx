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
          <section key={col.key} className="w-[18.5rem] shrink-0 rounded-xl p-1.5" style={{ backgroundColor: `color-mix(in oklab, ${col.color ?? "#8b8aa3"} 9%, var(--color-sd-canvas))` }} aria-label={`${col.label}: ${col.count}`}>
            <header className="flex items-center justify-between gap-2 px-2.5 py-2.5 text-[0.875rem] font-extrabold text-sd-title">
              <span className="flex items-center gap-1.5">
                {col.color ? <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: col.color }} /> : null}
                {col.label}
              </span>
              <span className="rounded-full bg-white px-2 text-[0.75rem] font-bold tabular-nums text-sd-muted">{col.count}</span>
            </header>
            <ul className="space-y-2 pb-1">
              {col.cards.map((c) => (
                <li
                  key={c.id}
                  className="rounded-[1rem] bg-white p-3 text-sm shadow-card"
                  style={c.color ? { boxShadow: `inset 3px 0 0 ${c.color}` } : undefined}
                  title={c.colorLabel}
                >
                  <div className="font-mono text-[0.75rem] text-sd-ref">{c.ref}</div>
                  <Link href={c.href} className="mt-1 block font-bold leading-snug text-sd-title hover:text-indigo-700">
                    {c.title}
                  </Link>
                  {c.meta ? <div className="mt-1 text-xs text-slate-500">{c.meta}</div> : null}
                  {move ? (
                    <ActionForm action={move.action(c.id)} hideSubmit className="mt-2">
                      <div className="flex gap-1">
                        <select name="value" defaultValue="" aria-label={c.moveLabel ?? `Move ${c.ref} to`} className="min-w-0 flex-1 rounded-[0.5rem] border border-sd-border bg-white px-1.5 py-1 text-xs">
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
                        <button className="rounded-[0.5rem] bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100">Move</button>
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
