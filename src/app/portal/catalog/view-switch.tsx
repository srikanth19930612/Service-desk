"use client";

import { useActionState } from "react";
import { Columns2, LayoutGrid, List, type LucideIcon } from "lucide-react";
import { cx } from "@/components/ui";
import { CATALOG_VIEWS, type CatalogView } from "@/lib/portal-catalog-view";
import { saveCatalogViewAction } from "./actions";

const ICON: Record<CatalogView, LucideIcon> = { panel: Columns2, card: LayoutGrid, list: List };

/**
 * Phase 362: the catalog's view control, drawn like the request list's layout toggle: three joined
 * buttons, the current layout pressed (`aria-pressed`). A click saves the layout as the person's own
 * and the page comes back in it, in the category and search they were on. Real buttons in a form, so
 * Tab reaches each and Enter or Space picks it. The group does not clip its buttons, so the focus
 * ring shows whole.
 */
export function CatalogViewSwitch({ current }: { current: CatalogView }) {
  const [state, action, pending] = useActionState(saveCatalogViewAction, undefined);
  return (
    <form action={action} className="flex items-center gap-2" aria-busy={pending || undefined}>
      {state?.error ? (
        <span role="alert" className="text-[0.8rem] text-red-700">
          {state.error}
        </span>
      ) : null}
      <div role="group" aria-label="Layout" className="inline-flex h-[2rem] rounded border border-sd-input bg-white">
        {(Object.keys(CATALOG_VIEWS) as CatalogView[]).map((v, i) => {
          const Icon = ICON[v];
          return (
            <button
              key={v}
              type="submit"
              name="view"
              value={v}
              aria-pressed={v === current}
              title={`${CATALOG_VIEWS[v]} view`}
              className={cx("relative flex cursor-pointer items-center gap-1 px-2.5 first:rounded-l-[0.1875rem] last:rounded-r-[0.1875rem] focus-visible:z-10", i > 0 && "border-l border-sd-input", v === current ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50")}
            >
              <Icon className="h-4 w-4" aria-hidden />
              <span className="sr-only">{CATALOG_VIEWS[v]}</span>
            </button>
          );
        })}
      </div>
    </form>
  );
}
