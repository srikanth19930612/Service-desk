// The reference's screen archetypes. Every module list, record and form is laid out with
// these, so the whole console looks the same: a white page panel, the view name as the
// title with a drop-down of views, a toolbar with the page range on the right, filters
// behind a Filter button, and record pages with an action bar and a properties column.
// Server-safe: no hooks.
import { ChevronDown, ChevronLeft, ChevronRight, ListFilter } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

export type ViewLink = { key: string; label: string; href: string };

/** The current view as the page title, with the other views in a drop-down. */
export function ViewSelector({ title, count, views, current, label, saved }: { title: string; count?: string; views?: ViewLink[]; current?: string; label: string; saved?: ReactNode }) {
  if (!views?.length) {
    return (
      <div className="flex items-baseline gap-2">
        <h1 className="text-lg font-semibold leading-7 text-sd-title">{title}</h1>
        {count ? <span className="text-[13px] text-sd-muted">{count}</span> : null}
      </div>
    );
  }
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded px-1 hover:bg-slate-100">
        <h1 className="text-lg font-semibold leading-7 text-sd-title">{title}</h1>
        <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden />
        {count ? <span className="ml-2 text-[13px] font-normal text-sd-muted">{count}</span> : null}
      </summary>
      <nav className="absolute left-0 z-40 mt-1 w-[min(20rem,calc(100vw-2rem))] rounded-md border border-sd-border bg-white p-2 shadow-lg" aria-label={label}>
        <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Views</div>
        {views.map((v) => (
          <Link key={v.key} href={v.href} className={cx("block rounded px-2 py-1 text-[13px]", v.key === current ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-700 hover:bg-slate-50")}>
            {v.label}
          </Link>
        ))}
        {saved}
      </nav>
    </details>
  );
}

/** "1 - 25 of 120" with previous and next, for the right end of a toolbar. */
export function Paging({ total, page, size, hrefFor, noun }: { total: number; page: number; size: number; hrefFor: (page: number) => string; noun?: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const arrow = "rounded p-1 hover:bg-slate-100";
  const dim = "p-1 text-slate-300";
  return (
    <div className="flex items-center gap-1 text-[12px] text-sd-muted">
      <span className="tabular-nums">
        {from} - {to} of {total}
        {noun ? ` ${noun}` : ""}
      </span>
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} aria-label="Previous page" className={arrow}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        <span className={dim}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </span>
      )}
      {page < pages ? (
        <Link href={hrefFor(page + 1)} aria-label="Next page" className={arrow}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        <span className={dim}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </span>
      )}
    </div>
  );
}

/** A small white toolbar button (the reference's 12px buttons). */
export const toolButton = "inline-flex h-[30px] items-center gap-1 rounded border border-sd-input bg-white px-2.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

/** The Filter button and its drop-down panel; the button is highlighted while a filter is applied. */
export function FilterPanel({ active, children, label = "Filter" }: { active: boolean; children: ReactNode; label?: string }) {
  return (
    <details className="relative">
      <summary className={cx(toolButton, "cursor-pointer list-none", active && "border-indigo-300 bg-indigo-50 text-indigo-700")}>
        <ListFilter className="h-3.5 w-3.5" aria-hidden />
        {label}
      </summary>
      <div className="absolute left-0 z-30 mt-1 w-[min(60rem,calc(100vw-6rem))] rounded-md border border-sd-border bg-white p-3 shadow-lg">{children}</div>
    </details>
  );
}

/**
 * A module list: the white page panel with the view selector and layout/new controls on
 * the first row, the toolbar (filter, actions, paging) on the second, then the rows.
 */
export function ListScreen({
  selector,
  right,
  toolbar,
  paging,
  children,
  below,
}: {
  /** Usually a <ViewSelector>. */
  selector: ReactNode;
  /** Layout toggles and the New button. */
  right?: ReactNode;
  /** Filter button and the actions on selected rows. */
  toolbar?: ReactNode;
  paging?: ReactNode;
  children: ReactNode;
  /** Anything under the rows (a board's legend, notes). */
  below?: ReactNode;
}) {
  return (
    <div className="-m-4 flex min-h-[calc(100vh-3rem)] flex-col bg-white md:-m-6">
      <div className="flex flex-wrap items-center gap-3 border-b border-sd-border px-4 py-2.5 md:px-6">
        {selector}
        {right ? <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div> : null}
      </div>
      {toolbar || paging ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-sd-border px-4 py-2 md:px-6">
          {toolbar}
          {paging ? <div className="ml-auto">{paging}</div> : null}
        </div>
      ) : null}
      <div className="min-w-0 flex-1">{children}</div>
      {below ? <div className="px-4 py-3 md:px-6">{below}</div> : null}
    </div>
  );
}

/** The reference's record page: action bar, title block, tabs over the content, properties beside it. */
export function RecordScreen({
  actions,
  icon,
  reference,
  title,
  badges,
  meta,
  tabs,
  current,
  children,
  aside,
}: {
  actions: ReactNode;
  icon?: ReactNode;
  reference?: string;
  title: string;
  badges?: ReactNode;
  meta?: ReactNode;
  tabs?: { key: string; label: string; href: string; badge?: string }[];
  current?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="-m-4 flex min-h-[calc(100vh-3rem)] flex-col bg-white md:-m-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-sd-border px-4 py-2 md:px-6">{actions}</div>
      <div className="flex flex-wrap items-start gap-3 px-4 pt-4 md:px-6">
        {icon ? (
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600" aria-hidden>
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            {reference ? <span className="text-xl text-slate-400">{reference}</span> : null}
            <h1 className="text-xl font-semibold text-sd-title">{title}</h1>
            {badges}
          </div>
          {meta ? <div className="mt-0.5 text-xs text-slate-600">{meta}</div> : null}
        </div>
      </div>
      <div className={cx("grid flex-1 gap-6 px-4 pb-6 pt-3 md:px-6", aside ? "lg:grid-cols-[1fr_21rem]" : null)}>
        <div className="min-w-0 space-y-4">
          {tabs?.length ? (
            <nav className="mb-4 flex flex-wrap gap-1 border-b border-sd-border text-[13px]" aria-label="Sections">
              {tabs.map((t) => (
                <Link key={t.key} href={t.href} className={cx("-mb-px border-b-2 px-3 py-2 font-semibold", t.key === current ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900")}>
                  {t.label}
                  {t.badge ? <span className="ml-1 text-xs font-normal text-slate-400">{t.badge}</span> : null}
                </Link>
              ))}
            </nav>
          ) : null}
          {children}
        </div>
        {aside ? <aside className="space-y-4">{aside}</aside> : null}
      </div>
    </div>
  );
}

/** The reference's form page: a white panel with a header bar; the footer holds the buttons. */
export function FormScreen({ title, subtitle, right, children }: { title: string; subtitle?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="-m-4 flex min-h-[calc(100vh-3rem)] flex-col bg-white md:-m-6">
      <div className="flex flex-wrap items-center gap-3 border-b border-sd-border px-4 py-2.5 md:px-6">
        <div>
          <h1 className="text-lg font-semibold leading-7 text-sd-title">{title}</h1>
          {subtitle ? <p className="text-[13px] text-sd-muted">{subtitle}</p> : null}
        </div>
        {right ? <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div> : null}
      </div>
      <div className="flex-1 px-4 py-5 md:px-6">{children}</div>
    </div>
  );
}

/** The sticky footer bar of a form: put the SubmitButton and a Cancel link inside. */
export function FormFooter({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 -mx-4 mt-6 flex flex-wrap items-center gap-2 border-t border-sd-border bg-white px-4 py-3 md:-mx-6 md:px-6">{children}</div>;
}
