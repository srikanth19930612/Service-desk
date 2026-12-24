// The reference's Table Settings on the change and release lists: which column sorts the rows,
// which way, and how many rows a page shows. A plain GET form, so it works before the page has
// loaded its scripts and the choice stays in the address. Phase 193: and how often the list
// reloads itself while it is open, a choice kept for the person (their own form beside it).
import { SlidersHorizontal } from "lucide-react";
import { saveListDensityAction, saveListRefreshAction } from "@/app/(console)/list-refresh-actions";
import { DENSITIES, type DensityList, type ListDensity } from "@/lib/list-density";
import { ActionForm } from "@/components/action-form";
import { ListRefresher } from "@/components/list-refresher";
import { listToolButton } from "@/components/screens";
import { cx } from "@/components/ui";
import { REFRESH_MINUTES, refreshLabel, type RefreshList } from "@/lib/list-refresh";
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
  refresh,
  density,
  densityList,
  sizes = PAGE_SIZES,
}: {
  /** The list's path. */
  action: string;
  sorts: Record<string, SortColumn>;
  sort: string | null;
  dir: SortDir;
  size: number;
  /** Other address values to keep (view, search, layout); a list of values for a repeated one (Phase 213: the request list's columns). */
  keep: Record<string, string | string[]>;
  /** What the view sorts by when no column is picked, as words. */
  defaultOrder: string;
  /** The address names of the three settings (Phase 191: a tab beside another list uses its own). */
  names?: { sort: string; dir: string; size: string };
  /** The rows per page when none is chosen. */
  defaultSize?: number;
  /** Phase 193: the list's key and how often this person has it reload itself (0: never). */
  refresh?: { list: RefreshList; minutes: number };
  /** Phase 214: this person's row spacing for the list (needs `refresh` for the list's key, or `densityList`). */
  density?: ListDensity;
  /** Phase 356: the list's key for the density, on a list without a refresh frequency (the portal's requests). */
  densityList?: DensityList;
  /** Phase 356: the rows-per-page choices, when they are not the console's. */
  sizes?: readonly number[];
}) {
  const densityOf = densityList ?? refresh?.list;
  const active = Boolean(sort) || size !== defaultSize || Boolean(refresh?.minutes) || density === "compact";
  const id = `table-settings${action.replace(/[^a-z0-9]+/gi, "-")}`;
  return (
    <details data-menu="table-settings" className="relative">
      <summary title="Table settings" aria-label="Table settings" className={cx(iconTool, "cursor-pointer list-none", active && "bg-indigo-50 text-indigo-700")}>
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-64 space-y-3 rounded-md border border-sd-border bg-white p-3 text-[0.8rem] shadow-lg">
        <form method="get" action={action} className="space-y-2">
          {Object.entries(keep)
            .flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).filter(Boolean).map((one, i) => [k, one, i] as const))
            .map(([k, v, i]) => (
              <input key={`${k}-${i}`} type="hidden" name={k} value={v} />
            ))}
          {/* Labels apart from their selects, so each select is named by its label alone. The keys draw
              the two anew when a column head changed the sort, so Apply does not put the old one back. */}
          <div>
            <label htmlFor={`${id}-sort`} className="block text-sd-muted">
              Sort by column
            </label>
            <select key={sort ?? ""} id={`${id}-sort`} name={names.sort} defaultValue={sort ?? ""} className={field}>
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
            <select key={dir} id={`${id}-dir`} name={names.dir} defaultValue={dir} className={field}>
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-size`} className="block text-sd-muted">
              Records per page
            </label>
            <select id={`${id}-size`} name={names.size} defaultValue={String(size)} className={field}>
              {sizes.map((n) => (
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
        {refresh ? (
          // The person's own choice, saved for them: it stays on reloads and on other visits.
          <div className="border-t border-sd-border pt-2">
            <ActionForm action={saveListRefreshAction.bind(null, refresh.list)} hideSubmit className="space-y-2">
              <div>
                <label htmlFor={`${id}-refresh`} className="block text-sd-muted">
                  Refresh frequency
                </label>
                <select id={`${id}-refresh`} name="refresh" defaultValue={String(refresh.minutes)} className={field}>
                  {REFRESH_MINUTES.map((m) => (
                    <option key={m} value={m}>
                      {refreshLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className={listToolButton}>
                Save
              </button>
            </ActionForm>
          </div>
        ) : null}
        {densityOf && density ? (
          // Phase 214: the reference's Display density, also the person's own choice for the list.
          <div className="border-t border-sd-border pt-2">
            <ActionForm action={saveListDensityAction.bind(null, densityOf)} hideSubmit className="space-y-2">
              <div>
                <label htmlFor={`${id}-density`} className="block text-sd-muted">
                  Display density
                </label>
                {/* The key draws it anew when the page's own switch (Phase 428) changed the choice. */}
                <select key={density} id={`${id}-density`} name="density" defaultValue={density} className={field}>
                  {(Object.keys(DENSITIES) as ListDensity[]).map((d) => (
                    <option key={d} value={d}>
                      {DENSITIES[d]}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className={listToolButton}>
                Save density
              </button>
            </ActionForm>
          </div>
        ) : null}
      </div>
      {refresh ? <ListRefresher minutes={refresh.minutes} /> : null}
    </details>
  );
}
