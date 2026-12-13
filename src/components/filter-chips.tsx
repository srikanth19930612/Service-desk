// Phase 373: what a dashboard link narrowed a list to, each chip a link that removes it.
import Link from "next/link";

export type FilterChip = { label: string; clearHref: string; what: string };

export function FilterChips({ chips }: { chips: FilterChip[] }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <Link
          key={c.what}
          href={c.clearHref}
          aria-label={`Clear the ${c.what} filter`}
          className="inline-flex h-6 items-center rounded-full border border-indigo-300 bg-indigo-50 px-3 text-[0.8rem] text-indigo-800 hover:bg-indigo-100"
        >
          {c.label} ×
        </Link>
      ))}
    </div>
  );
}
