// Phase 409: the note icon of a row in the Template view of the problem, change and release lists.
// As in the reference it tells a record that has notes from one that has none: filled, with the
// number of notes on it and in its name, so the difference is not left to the colour alone.
import { StickyNote } from "lucide-react";
import Link from "next/link";
import { cx } from "@/components/ui";

export function RowNoteLink({ href, reference, count }: { href: string; reference: string; count: number }) {
  const has = count > 0;
  return (
    <Link
      href={href}
      aria-label={has ? `Notes of ${reference} (${count})` : `Notes of ${reference}`}
      title={has ? `Notes (${count})` : "Notes"}
      data-notes={count}
      className={cx("relative inline-flex h-8 w-8 items-center justify-center rounded-[0.625rem] hover:bg-indigo-50 hover:text-indigo-700", has ? "text-amber-700" : "text-slate-500")}
    >
      <StickyNote className={cx("h-4 w-4", has && "fill-amber-200")} aria-hidden />
      {has ? (
        <span aria-hidden className="absolute right-0 top-0 min-w-[0.875rem] rounded-full bg-amber-700 px-0.5 text-center text-[0.625rem] font-bold leading-[0.875rem] text-white">
          {count > 9 ? "9+" : count}
        </span>
      ) : null}
    </Link>
  );
}
