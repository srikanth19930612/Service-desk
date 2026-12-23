// Phase 409: the reference's sort control beside the layout switch, for the layouts that have no
// column heads to sort by (Board, Card, Split): which field sorts the requests and which way, and
// on Card and Split how many a page shows. Links, not a form: the address then holds only what was
// chosen, and the list's own order (newest first) stays out of it.
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import Link from "next/link";
import { menuItem } from "@/components/screens";
import { cx } from "@/components/ui";
import type { SortDir } from "@/lib/list-table";

const heading = "px-3 pb-1 pt-2 text-[0.7333rem] font-semibold uppercase tracking-wide text-slate-400";
const DIRECTIONS: { dir: SortDir; label: string }[] = [
  { dir: "asc", label: "Ascending" },
  { dir: "desc", label: "Descending" },
];

export function RequestSortMenu({
  sorts,
  sort,
  dir,
  defaultOrder,
  hrefFor,
  size,
  sizes,
}: {
  /** The fields this layout can sort by, in the order offered. */
  sorts: Record<string, { label: string }>;
  /** The sort in the address; one this layout cannot make reads as the list's own order. */
  sort: string | null;
  dir: SortDir;
  /** The order when no field is picked, as words. */
  defaultOrder: string;
  hrefFor: (patch: { sort?: string | null; dir?: SortDir; size?: number }) => string;
  /** Rows per page and its choices, on the layouts that page. */
  size?: number;
  sizes?: readonly number[];
}) {
  const current = sort && Object.hasOwn(sorts, sort) ? sort : null;
  const label = current ? sorts[current].label : defaultOrder;
  const way = current ? (dir === "asc" ? "ascending" : "descending") : null;
  const Arrow = dir === "asc" && current ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  return (
    <details data-menu="sort" className="relative">
      <summary
        title="Sort"
        aria-label={`Sort: ${label}${way ? `, ${way}` : ""}`}
        className={cx("flex h-[2rem] cursor-pointer list-none items-center gap-1.5 rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] [&::-webkit-details-marker]:hidden", current ? "text-indigo-700" : "text-slate-600")}
      >
        <Arrow className="h-4 w-4" aria-hidden />
        <span className="max-w-40 truncate">{label}</span>
      </summary>
      <div className="absolute right-0 z-30 mt-1 max-h-[70vh] w-60 overflow-y-auto rounded-md border border-sd-border bg-white py-1 shadow-lg">
        <nav aria-label="Sort by">
          <div className={heading}>Sort by</div>
          <Link href={hrefFor({ sort: null })} aria-current={current ? undefined : "true"} className={cx(menuItem, !current && "font-semibold")}>
            {defaultOrder}
          </Link>
          {Object.entries(sorts).map(([key, s]) => (
            <Link key={key} href={hrefFor({ sort: key, dir })} aria-current={current === key ? "true" : undefined} className={cx(menuItem, current === key && "font-semibold")}>
              {s.label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Sort order" className="border-t border-sd-border">
          <div className={heading}>Order</div>
          {current ? (
            DIRECTIONS.map((d) => (
              <Link key={d.dir} href={hrefFor({ sort: current, dir: d.dir })} aria-current={dir === d.dir ? "true" : undefined} className={cx(menuItem, dir === d.dir && "font-semibold")}>
                {d.label}
              </Link>
            ))
          ) : (
            <p className="px-3 pb-2 text-[0.8rem] text-sd-muted">Pick a field above to choose the order.</p>
          )}
        </nav>
        {size !== undefined && sizes ? (
          <nav aria-label="Records per page" className="border-t border-sd-border">
            <div className={heading}>Records per page</div>
            <div className="flex flex-wrap gap-1 px-3 pb-2">
              {sizes.map((n) => (
                <Link
                  key={n}
                  href={hrefFor({ size: n })}
                  aria-current={size === n ? "true" : undefined}
                  className={cx("rounded border px-2 py-0.5 text-[0.8125rem] tabular-nums", size === n ? "border-indigo-300 bg-indigo-50 font-semibold text-indigo-700" : "border-sd-input text-slate-700 hover:bg-slate-50")}
                >
                  {n}
                </Link>
              ))}
            </div>
          </nav>
        ) : null}
      </div>
    </details>
  );
}
