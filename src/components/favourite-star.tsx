// Phase 218: the star beside a view in a list's view menu (the reference's "Add to favorites"), and
// the Favourites section at the top of the menu. Plain forms, so they work before the page's
// scripts load; the list reloads with the new Favourites. Phase 219: the section shows when it is
// empty too (as the reference's does), and each favourite moves up and down.
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, Star } from "lucide-react";
import { moveFavouriteViewAction, setFavouriteViewAction } from "@/app/(console)/favourite-view-actions";
import type { ViewLink } from "@/components/screens";
import { ViewMenuSearch } from "@/components/view-menu-search";
import { cx } from "@/components/ui";
import { customViewKey, type FavouriteList } from "@/lib/favourite-views";

const iconButton = "flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-white";

export function FavouriteStar({ list, viewKey, label, on }: { list: FavouriteList; viewKey: string; label: string; on: boolean }) {
  const words = on ? `Remove ${label} from favourites` : `Add ${label} to favourites`;
  return (
    <form action={setFavouriteViewAction.bind(null, list, viewKey, !on)} className="flex shrink-0">
      <button type="submit" aria-label={words} aria-pressed={on} title={on ? "Remove from favourites" : "Add to favourites"} className={cx(iconButton, "hover:text-amber-500")}>
        <Star className={cx("h-3.5 w-3.5", on && "fill-amber-400 text-amber-500")} aria-hidden />
      </button>
    </form>
  );
}

function MoveButton({ list, viewKey, label, by }: { list: FavouriteList; viewKey: string; label: string; by: -1 | 1 }) {
  const Icon = by < 0 ? ChevronUp : ChevronDown;
  return (
    <form action={moveFavouriteViewAction.bind(null, list, viewKey, by)} className="flex shrink-0">
      <button type="submit" aria-label={`Move ${label} ${by < 0 ? "up" : "down"}`} title={by < 0 ? "Move up" : "Move down"} className={cx(iconButton, "hover:text-indigo-700")}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </button>
    </form>
  );
}

const heading = "px-2 pb-1 pt-1 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted";

/** The person's favourite views of a list, in their order, each to move or take off. */
export function FavouriteViews({ list, links, current }: { list: FavouriteList; links: ViewLink[]; current?: string }) {
  return (
    <nav aria-label="Favourite views" className="mb-1 border-b border-sd-border pb-1">
      <div className={heading}>Favourites</div>
      {links.length ? (
        links.map((v, i) => (
          <div key={v.key} data-view-label={v.label} className={cx("flex items-center gap-0.5 rounded-md", v.key === current ? "bg-indigo-50" : "hover:bg-slate-100")}>
            <Link href={v.href} className={cx("min-w-0 flex-1 truncate px-2 py-1.5 text-[0.8125rem]", v.key === current ? "font-medium text-indigo-700" : "text-sd-text")}>
              {v.label}
            </Link>
            {i > 0 ? <MoveButton list={list} viewKey={v.key} label={v.label} by={-1} /> : null}
            {i < links.length - 1 ? <MoveButton list={list} viewKey={v.key} label={v.label} by={1} /> : null}
            <FavouriteStar list={list} viewKey={v.key} label={v.label} on />
          </div>
        ))
      ) : (
        <p className="px-2 py-1 text-[0.75rem] text-sd-muted">No favourites yet. Star a view to keep it here.</p>
      )}
    </nav>
  );
}

/**
 * What a list's view menu needs for favourites: the search box, the Favourites section, and the
 * star for each built-in view. `custom` are the list's custom or saved views the person sees, with
 * their links. A favourite that is not among the views given (deleted, or no longer the person's to
 * see) is left out.
 */
export function favouriteMenu(
  list: FavouriteList,
  keys: string[],
  builtIn: ViewLink[],
  custom: { id: string; name: string; href: string }[],
  current?: string,
): { search: ReactNode; favourites: ReactNode; star: (v: ViewLink) => ReactNode } {
  const byKey = new Map<string, ViewLink>([
    ...builtIn.map((v) => [v.key, v] as const),
    ...custom.map((c) => [customViewKey(c.id), { key: customViewKey(c.id), label: c.name, href: c.href }] as const),
  ]);
  const links = keys.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : []));
  const on = new Set(keys);
  return {
    search: <ViewMenuSearch />,
    favourites: <FavouriteViews list={list} links={links} current={current} />,
    star: (v) => <FavouriteStar list={list} viewKey={v.key} label={v.label} on={on.has(v.key)} />,
  };
}
