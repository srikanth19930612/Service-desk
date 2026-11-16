// The reference's Table Settings on the change and release lists: which column sorts the rows,
// which way, and how many rows a page shows. A plain GET form, so it works before the page has
// loaded its scripts and the choice stays in the address.
import { SlidersHorizontal } from "lucide-react";
import { listToolButton } from "@/components/screens";
import { cx } from "@/components/ui";
import { PAGE_SIZES, type SortColumn, type SortDir } from "@/lib/list-table";

const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] items-center justify-center rounded text-slate-600 hover:bg-slate-100";
const field = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export function TableSettings({
  action,
  sorts,
  sort,
  dir,
  size,
  keep,
  defaultOrder,
  names = { sort: "sort", dir: "dir", size: "size" },
  defaultSize = 25,
}: {
  /** The list's path. */
  action: string;
  sorts: Record<string, SortColumn>;
  sort: string | null;
  dir: SortDir;
  size: number;
  /** Other address values to keep (view, search, layout). */
  keep: Record<string, string>;
  /** What the view sorts by when no column is picked, as words. */
  defaultOrder: string;
  /** The address names of the three settings (Phase 191: a tab beside another list uses its own). */
  names?: { sort: string; dir: string; size: string };
  /** The rows per page when none is chosen. */
  defaultSize?: number;
}) {
  const active = Boolean(sort) || size !== defaultSize;
  const id = `table-settings${action.replace(/[^a-z0-9]+/gi, "-")}`;
  return (
    <details data-menu="table-settings" className="relative">
      <summary title="Table settings" aria-label="Table settings" className={cx(iconTool, "cursor-pointer list-none", active && "bg-indigo-50 text-indigo-700")}>
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
      </summary>
      <form method="get" action={action} className="absolute right-0 z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 text-[0.8rem] shadow-lg">
        {Object.entries(keep)
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
        {/* Labels apart from their selects, so each select is named by its label alone. */}
        <div>
          <label htmlFor={`${id}-sort`} className="block text-sd-muted">
            Sort by column
          </label>
          <select id={`${id}-sort`} name={names.sort} defaultValue={sort ?? ""} className={field}>
            <option value="">{defaultOrder}</option>
            {Object.entries(sorts).map(([key, c]) => (
              <option key={key} value={key}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-dir`} className="block text-sd-muted">
            Order
          </label>
          <select id={`${id}-dir`} name={names.dir} defaultValue={dir} className={field}>
            <option value="desc">Descending</option>
            <option value="asc">Ascending</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-size`} className="block text-sd-muted">
            Records per page
          </label>
          <select id={`${id}-size`} name={names.size} defaultValue={String(size)} className={field}>
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={listToolButton}>
          Apply
        </button>
      </form>
    </details>
  );
}
