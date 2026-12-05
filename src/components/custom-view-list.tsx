// The custom views in a list's view menu: everyone's public views, then the person's private
// ones; Edit and Delete on the person's own (the reference's "Public Views" and "My View").
import Link from "next/link";
import { Pencil } from "lucide-react";
import { ConfirmButton } from "@/components/action-form";
import { cx } from "@/components/ui";
import { deleteCustomViewAction } from "@/app/(console)/custom-view-actions";
import { FavouriteStar } from "@/components/favourite-star";
import { customViewKey } from "@/lib/favourite-views";
import type { ViewModule } from "@/lib/custom-view-fields";
import type { CustomView } from "@/lib/custom-views";
import type { FormState } from "@/lib/form";

const heading = "px-2 pb-1 pt-1 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted";

export function CustomViewList({
  module,
  views,
  current,
  hrefFor,
  favourites,
  deleteAction,
}: {
  /** The console list; the portal's list passes `deleteAction` instead. */
  module?: ViewModule;
  /** Phase 340: the server action that deletes one of the person's views (the console's by default). */
  deleteAction?: (id: string) => () => Promise<FormState>;
  views: CustomView[];
  current?: string;
  hrefFor: (id: string, edit?: boolean) => string;
  /** Phase 218: the person's favourite keys of this list; each view gets its star. */
  favourites?: string[];
}) {
  const row = (v: CustomView) => (
    <div key={v.id} data-view-label={v.name} className={cx("group flex items-center gap-1 rounded-md pl-2", v.id === current ? "bg-indigo-50" : "hover:bg-slate-100")}>
      <Link
        href={hrefFor(v.id)}
        aria-current={v.id === current ? "page" : undefined}
        className={cx("min-w-0 flex-1 truncate py-1.5 text-[0.8125rem]", v.id === current ? "font-medium text-indigo-700" : "text-sd-text")}
      >
        {v.name}
        {/* Two people may each keep a public view of the same name. */}
        {v.mine ? null : (
          <>
            {" "}
            <span className="text-[0.75rem] text-sd-muted">· {v.ownerName}</span>
          </>
        )}
      </Link>
      {favourites && module ? <FavouriteStar list={module} viewKey={customViewKey(v.id)} label={v.name} on={favourites.includes(customViewKey(v.id))} /> : null}
      {v.mine ? (
        <>
          <Link href={hrefFor(v.id, true)} aria-label={`Edit view ${v.name}`} title="Edit" className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-white hover:text-indigo-700">
            <Pencil className="h-3.5 w-3.5" aria-hidden />
          </Link>
          <ConfirmButton
            action={deleteAction ? deleteAction(v.id) : deleteCustomViewAction.bind(null, module!, v.id)}
            label="×"
            variant="ghost"
            confirm={`Delete the view "${v.name}"?${v.isPublic ? " Everyone who uses it loses it too." : ""}`}
            ariaLabel={`Delete view ${v.name}`}
            className="h-6! px-1.5!"
          />
        </>
      ) : null}
    </div>
  );
  const shared = views.filter((v) => v.isPublic);
  const mine = views.filter((v) => !v.isPublic);
  if (!shared.length && !mine.length) {
    return <p className="px-2 py-1.5 text-[0.75rem] text-sd-muted">No custom views yet. Make one with the filter icon next to the title.</p>;
  }
  return (
    <>
      {shared.length ? (
        <nav aria-label="Public views">
          <div className={heading}>Public views</div>
          {shared.map(row)}
        </nav>
      ) : null}
      {mine.length ? (
        <nav aria-label="My views" className={shared.length ? "mt-1 border-t border-sd-border pt-1" : undefined}>
          <div className={heading}>My views</div>
          {mine.map(row)}
        </nav>
      ) : null}
    </>
  );
}
