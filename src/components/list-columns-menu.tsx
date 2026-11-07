// A list's column chooser: the icon on its toolbar opens the columns to switch on and off, saved
// for this person. The form remounts after a save, so the ticks follow what was saved.
import { Columns3 } from "lucide-react";
import { saveListColumnsAction } from "@/app/(console)/list-columns-actions";
import { ActionForm } from "@/components/action-form";
import { listToolButton } from "@/components/screens";
import { cx } from "@/components/ui";
import { columnsOf, LIST_COLUMN_SETS, type ColumnList, type ListColumn } from "@/lib/list-columns";

const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] items-center justify-center rounded text-slate-600 hover:bg-slate-100";

export function ListColumnsMenu({ list, shown }: { list: ColumnList; shown: ListColumn[] }) {
  const on = new Set(shown.map((c) => c.key));
  return (
    <details data-menu="columns" className="relative">
      <summary title="Columns" aria-label="Columns" className={cx(iconTool, "cursor-pointer list-none")}>
        <Columns3 className="h-4 w-4" aria-hidden />
      </summary>
      <div className="absolute left-0 z-30 mt-1 w-60 rounded-md border border-sd-border bg-white p-3 text-[0.8667rem] shadow-lg">
        <ActionForm action={saveListColumnsAction.bind(null, list)} hideSubmit className="space-y-1">
          <p className="mb-1 text-[0.7333rem] text-sd-muted">{LIST_COLUMN_SETS[list].always} are always shown.</p>
          {columnsOf(list).map((c) => (
            <label key={c.key} className="flex items-center gap-2">
              <input type="checkbox" name="column" value={c.key} defaultChecked={on.has(c.key)} />
              {c.label}
            </label>
          ))}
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
