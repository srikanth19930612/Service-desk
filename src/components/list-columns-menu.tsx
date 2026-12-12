// A list's column chooser: the icon on its toolbar opens the columns to switch on and off and put
// in order (drag a row's handle, or the arrow keys on it), saved for this person. The form
// remounts after a save, so the ticks and the order follow what was saved.
import { Columns3 } from "lucide-react";
import { saveListColumnsAction } from "@/app/(console)/list-columns-actions";
import { ActionForm } from "@/components/action-form";
import { listToolButton } from "@/components/screens";
import { SortableTable } from "@/components/sortable-table";
import { cx } from "@/components/ui";
import type { FormState } from "@/lib/form";
import { chooserColumns, LIST_COLUMN_SETS, type ColumnList, type ListColumn } from "@/lib/list-columns";

const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] items-center justify-center rounded text-slate-600 hover:bg-slate-100";

export function ListColumnsMenu({
  list,
  shown,
  extra = [],
  action,
  align = "left",
}: {
  list: ColumnList;
  shown: ListColumn[];
  /** Phase 215: the list's additional fields, after its own columns. */
  extra?: ListColumn[];
  /** Phase 356: the save of a list outside the console (the portal's requests); the console's by default. */
  action?: (state: FormState, formData: FormData) => Promise<FormState>;
  /** Phase 356: the edge of the icon the panel opens from; "right" for an icon at the right end of a narrow screen. */
  align?: "left" | "right";
}) {
  const on = new Set(shown.map((c) => c.key));
  const rows = chooserColumns(list, shown, extra);
  return (
    <details data-menu="columns" className="relative">
      <summary title="Columns" aria-label="Columns" className={cx(iconTool, "cursor-pointer list-none")}>
        <Columns3 className="h-4 w-4" aria-hidden />
      </summary>
      <div className={cx("absolute z-30 mt-1 w-72 rounded-md border border-sd-border bg-white p-3 text-[0.8667rem] shadow-lg", align === "right" ? "right-0" : "left-0")}>
        <ActionForm action={action ?? saveListColumnsAction.bind(null, list)} hideSubmit className="space-y-1">
          <p className="mb-1 text-[0.7333rem] text-sd-muted">
            {LIST_COLUMN_SETS[list].always} are always shown. {on.size}/{rows.length} chosen; drag to change their order.
          </p>
          <SortableTable
            head={["Column"]}
            rows={rows.map((c) => ({
              key: c.key,
              label: c.label,
              cells: [
                <label key="c" className="flex items-center gap-2">
                  <input type="checkbox" name="column" value={c.key} defaultChecked={on.has(c.key)} />
                  {c.label}
                </label>,
              ],
            }))}
          />
          <div className="mt-2 flex gap-2">
            <button className={listToolButton}>Show columns</button>
            <button name="op" value="reset" className={listToolButton}>
              Reset
            </button>
          </div>
        </ActionForm>
      </div>
    </details>
  );
}
