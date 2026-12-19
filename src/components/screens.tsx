// The screen archetypes. Every module list, record and form is laid out with these, so the
// whole console looks the same: a white page with the view name as the title (a drop-down
// of views), a toolbar with the page range on the right, filters behind a filter button, and
// record pages with an action bar, the record on the left and its properties in a flush
// column on the right.
// Server-safe: no hooks, and no server-only imports (client components import from here too).
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Boxes,
  Bug,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  ClipboardList,
  Clock,
  FileText,
  FolderKanban,
  GitBranch,
  History,
  Layers,
  ListChecks,
  ListFilterPlus,
  Megaphone,
  Monitor,
  Network,
  NotebookPen,
  Rocket,
  ShoppingBag,
  ShoppingCart,
  Shuffle,
  StickyNote,
  Ticket,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { FormTemplatePicker } from "@/components/screens-client";
import { cx, groupItem, menuItem, rowTitleLink } from "@/components/ui";

// The shared class strings live in ui.tsx (client components import them from there).
export { groupItem, listToolButton, menuItem, rowIconLink, rowTitleLink } from "@/components/ui";

/** True for the values a row shows as a dash. */
const isBlank = (v: ReactNode) => v === null || v === undefined || v === "" || v === false;

// ---------------------------------------------------------------------------------------
// List kit
// ---------------------------------------------------------------------------------------

export type ViewLink = { key: string; label: string; href: string };
export type Crumb = { label: string; href: string };

const viewTitle = "text-[1.375rem] font-semibold leading-8 tracking-[-0.015em] text-sd-title";

/** The current view as the page title, with the other views in a drop-down. */
export function ViewSelector({
  title,
  count,
  views,
  current,
  label,
  saved,
  crumbs,
  search,
  favourites,
  star,
  sections,
  foot,
}: {
  title: string;
  count?: string;
  views?: ViewLink[];
  current?: string;
  label: string;
  /** Saved views, listed under the views after a divider. */
  saved?: ReactNode;
  /** A breadcrumb above the title (tree pages: "All assets / IT assets / Laptops"). */
  crumbs?: Crumb[];
  /** Phase 218: the reference's Search Views box at the top of the menu. */
  search?: ReactNode;
  /** Phase 218: the person's favourite views, above the views. */
  favourites?: ReactNode;
  /** Phase 218: the star beside a view (add to or remove from favourites). */
  star?: (view: ViewLink) => ReactNode;
  /**
   * Phase 242: the views in named sections (the request list's My groups, Public views and Shared
   * requests), in place of one "Views" list. A search hides a section none of whose views match.
   */
  sections?: { label: string; views: ViewLink[] }[];
  /** Phase 242: views at the foot of the menu, never hidden by a search (the reference's Trashed and Archived). */
  foot?: (ViewLink & { icon?: ReactNode })[];
}) {
  const viewRow = (v: ViewLink) =>
    star ? (
      <div key={v.key} data-view-label={v.label} className={cx("flex items-center gap-1 rounded-md", v.key === current ? "bg-indigo-50" : "hover:bg-slate-100")}>
        <Link
          href={v.href}
          aria-current={v.key === current ? "page" : undefined}
          className={cx("min-w-0 flex-1 truncate px-2 py-1.5 text-[0.8125rem]", v.key === current ? "font-medium text-indigo-700" : "text-sd-text")}
        >
          {v.label}
        </Link>
        {star(v)}
      </div>
    ) : (
      <Link
        key={v.key}
        href={v.href}
        data-view-label={v.label}
        aria-current={v.key === current ? "page" : undefined}
        className={cx("block rounded-md px-2 py-1.5 text-[0.8125rem]", v.key === current ? "bg-indigo-50 font-medium text-indigo-700" : "text-sd-text hover:bg-slate-100")}
      >
        {v.label}
      </Link>
    );
  const sectionHeading = "px-2 pb-1 pt-1 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted";
  const selector = !views?.length ? (
    <div className="flex items-baseline gap-2">
      <h1 className={viewTitle}>{title}</h1>
      {count ? <span className="text-[0.875rem] tabular-nums text-sd-muted">{count}</span> : null}
    </div>
  ) : (
    <details data-menu="views" className="relative">
      <summary className="group -ml-1.5 flex cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
        <h1 className={viewTitle}>{title}</h1>
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-sd-border text-slate-500 group-hover:border-sd-input" aria-hidden>
          <ChevronDown className="h-3.5 w-3.5" />
        </span>
        {count ? <span className="ml-1 text-[0.875rem] font-normal tabular-nums text-sd-muted">{count}</span> : null}
      </summary>
      <nav data-view-menu className="absolute left-0 z-40 mt-1.5 max-h-[min(36rem,80vh)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop" aria-label={label}>
        {search}
        {favourites}
        {sections ? (
          sections
            .filter((s) => s.views.length)
            .map((s) => (
              <nav key={s.label} aria-label={s.label} data-view-section className="pb-1">
                <div className={sectionHeading}>{s.label}</div>
                {s.views.map(viewRow)}
              </nav>
            ))
        ) : (
          <>
            <div className={sectionHeading}>Views</div>
            {views.map(viewRow)}
          </>
        )}
        {saved ? <div className="mt-1 border-t border-sd-border pt-1">{saved}</div> : null}
        {foot?.length ? (
          <div data-view-foot className="mt-1 border-t border-sd-border pt-1">
            {foot.map((v) => (
              <Link
                key={v.key}
                href={v.href}
                aria-current={v.key === current ? "page" : undefined}
                className={cx("flex items-center gap-2 rounded-md px-2 py-1.5 text-[0.8125rem]", v.key === current ? "bg-indigo-50 font-medium text-indigo-700" : "text-sd-text hover:bg-slate-100")}
              >
                {v.icon}
                {v.label}
              </Link>
            ))}
          </div>
        ) : null}
      </nav>
    </details>
  );
  if (!crumbs?.length) return selector;
  return (
    <div className="min-w-0">
      <nav aria-label="Breadcrumb" className="mb-0.5 text-[0.8125rem] text-sd-label">
        {crumbs.map((c, i) => (
          <Fragment key={`${i}-${c.href}`}>
            {i > 0 ? <span aria-hidden className="mx-1 text-slate-400"> / </span> : null}
            <Link href={c.href} className="hover:text-indigo-700 hover:underline">
              {c.label}
            </Link>
          </Fragment>
        ))}
      </nav>
      {selector}
    </div>
  );
}

/** "1 - 25 of 120" with previous and next, for the right end of a toolbar. */
export function Paging({ total, page, size, hrefFor, noun }: { total: number; page: number; size: number; hrefFor: (page: number) => string; noun?: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const arrow = "rounded-md p-1 text-slate-600 hover:bg-slate-100";
  const dim = "p-1 text-slate-300";
  return (
    <div className="flex items-center gap-1 text-[0.8125rem] text-sd-muted">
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

/**
 * A column head that sorts the list, with an arrow on the active sort: down for descending, up for
 * ascending, none when another column sorts (the console's request list; Phase 356: the portal's).
 */
export function SortHead({ label, href, arrow }: { label: string; href: string; arrow: "down" | "up" | null }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 hover:text-indigo-700">
      {label}
      {arrow === "down" ? <ArrowDown className="h-3 w-3" aria-hidden /> : arrow === "up" ? <ArrowUp className="h-3 w-3" aria-hidden /> : null}
    </Link>
  );
}

/** A small white toolbar button (the older 30px style, kept for record pages not yet moved to the record kit). */
export const toolButton = "inline-flex h-8 items-center gap-1.5 rounded-md border border-sd-input bg-white px-2.5 text-[0.8125rem] font-medium text-sd-text hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

/** The filter icon and its drop-down panel; the icon is tinted and dotted while a filter is applied. */
export function FilterPanel({ active, children, label = "Filter" }: { active: boolean; children: ReactNode; label?: string }) {
  return (
    <details className="relative">
      <summary
        title={label}
        aria-label={label}
        className={cx(
          "relative inline-flex h-[1.875rem] w-[1.875rem] cursor-pointer list-none items-center justify-center rounded-md border text-sd-muted hover:bg-slate-50 hover:text-sd-title [&::-webkit-details-marker]:hidden",
          active ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-sd-input bg-white",
        )}
      >
        <ListFilterPlus className="h-4 w-4" aria-hidden />
        {active ? <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border-2 border-sd-surface bg-indigo-600" aria-hidden /> : null}
      </summary>
      <div className="absolute left-0 z-30 mt-1.5 w-[min(60rem,calc(100vw-6rem))] rounded-[0.875rem] border border-sd-border bg-white p-4 shadow-pop">{children}</div>
    </details>
  );
}

/**
 * The list toolbar row: the tools on the left, the page range and icon tools on the right.
 * Lists that keep their toolbar inside a form of their own (requests, the assets bulk form)
 * render this directly so they look the same as ListScreen's.
 */
export function ListToolbar({ children, paging, tools }: { children?: ReactNode; paging?: ReactNode; tools?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pb-3 md:px-6">
      {children}
      {paging || tools ? (
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {paging}
          {tools}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A module list: the white page panel with the view selector, filter and layout controls on
 * the first row, the toolbar (search, New, actions, paging) on the second, then the rows.
 */
export function ListScreen({
  selector,
  filter,
  right,
  toolbar,
  paging,
  tools,
  above,
  embedded = false,
  children,
  below,
}: {
  /** Usually a <ViewSelector>. */
  selector: ReactNode;
  /** The filter icon (FilterPanel) or a search, right after the title behind a divider. */
  filter?: ReactNode;
  /** Layout toggles and other title-row links. */
  right?: ReactNode;
  /** Search, the New button and the actions on selected rows. */
  toolbar?: ReactNode;
  paging?: ReactNode;
  /** Icon tools at the right end of the toolbar, after the paging. */
  tools?: ReactNode;
  /** A full-width first row inside the panel, without padding (the home tabs). */
  above?: ReactNode;
  /** Inside a TreeScreen: no bleed to the page edges and no minimum height. */
  embedded?: boolean;
  children: ReactNode;
  /** Anything under the rows (a board's legend, notes). */
  below?: ReactNode;
}) {
  return (
    <div className={cx("flex flex-col bg-white", embedded ? "min-w-0 rounded-[inherit]" : "min-h-[calc(100dvh-7rem)] rounded-xl shadow-card")}>
      {above}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-3 pt-5 md:px-6">
        {/* The filter lines up with the title line, also when a breadcrumb sits above the title. */}
        <div className="flex min-w-0 items-end gap-3 max-sm:flex-wrap">
          {selector}
          {filter ? (
            <div className="flex min-w-0 items-center gap-2 max-sm:flex-wrap">
              <span className="h-5 w-px bg-sd-border max-sm:hidden" aria-hidden />
              {filter}
            </div>
          ) : null}
        </div>
        {right ? <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div> : null}
      </div>
      {toolbar || paging || tools ? (
        <ListToolbar paging={paging} tools={tools}>
          {toolbar}
        </ListToolbar>
      ) : null}
      <div className="min-w-0 flex-1">{children}</div>
      {below ? <div className="px-4 py-3 md:px-6">{below}</div> : null}
    </div>
  );
}

/**
 * The list's New button, in the same neutral style as the other toolbar buttons. With
 * templates, a caret beside it opens a menu of "new from this template" links.
 */
export function NewSplitButton({
  href,
  label,
  templates,
  templateHref,
  templatesLabel,
}: {
  href: string;
  /** The link's visible name, for example "New problem". */
  label: string;
  templates?: { id: string; name: string }[];
  templateHref?: (id: string) => string;
  /** Name of the caret, for example "New problem from a template". */
  templatesLabel?: string;
}) {
  const menu = templates?.length && templateHref ? templates : null;
  const caretLabel = templatesLabel ?? `${label} from a template`;
  return (
    <div className="relative inline-flex h-8 items-stretch rounded-[0.625rem] bg-indigo-600 text-[0.8125rem] font-bold text-white shadow-[0_6px_16px_-6px_var(--color-indigo-500)]">
      <Link href={href} className={cx("inline-flex items-center whitespace-nowrap px-3 hover:bg-indigo-700", menu ? "rounded-l-[0.625rem]" : "rounded-[0.625rem]")}>
        {label}
      </Link>
      {menu && templateHref ? (
        <details data-menu="new-templates" className="border-l border-white/25">
          <summary title={caretLabel} aria-label={caretLabel} className="flex h-full cursor-pointer list-none items-center rounded-r-[0.625rem] px-2 hover:bg-indigo-700 [&::-webkit-details-marker]:hidden">
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          </summary>
          <div className="absolute left-0 top-full z-30 mt-1 w-56 rounded-[0.875rem] border border-sd-border bg-white p-1 font-normal text-sd-text shadow-pop">
            {menu.map((t) => (
              <Link key={t.id} href={templateHref(t.id)} className={menuItem}>
                {t.name}
              </Link>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

/**
 * Each module's icon: a glyph on a soft tile of the module's colour. The colours are fixed hues
 * (not the accent); the tile is a tint of the same hue, so it reads in light and dark.
 */
const MODULE_ICON: Record<string, { label: string; color: string; Icon: LucideIcon }> = {
  incident: { label: "Incident", color: "oklch(64% 0.19 45)", Icon: Ticket },
  service: { label: "Service request", color: "oklch(60% 0.12 180)", Icon: ShoppingBag },
  problem: { label: "Problem", color: "oklch(56% 0.22 295)", Icon: Bug },
  change: { label: "Change", color: "oklch(58% 0.19 258)", Icon: Shuffle },
  release: { label: "Release", color: "oklch(58% 0.19 258)", Icon: Rocket },
  project: { label: "Project", color: "oklch(60% 0.15 160)", Icon: FolderKanban },
  solution: { label: "Solution", color: "oklch(70% 0.16 75)", Icon: BookOpen },
  purchase: { label: "Purchase order", color: "oklch(60% 0.13 230)", Icon: ShoppingCart },
  contract: { label: "Contract", color: "oklch(55% 0.03 264)", Icon: FileText },
  ci: { label: "Configuration item", color: "oklch(62% 0.12 210)", Icon: Boxes },
  asset: { label: "Asset", color: "oklch(55% 0.03 264)", Icon: Monitor },
  announcement: { label: "Announcement", color: "oklch(60% 0.2 0)", Icon: Megaphone },
  task: { label: "Task", color: "oklch(55% 0.2 277)", Icon: ListChecks },
  maintenance: { label: "Maintenance", color: "oklch(64% 0.19 45)", Icon: Wrench },
};

export type ModuleKind = "incident" | "service" | "problem" | "change" | "release" | "project" | "solution" | "purchase" | "contract" | "ci" | "asset" | "announcement" | "task" | "maintenance";

/**
 * A module's icon: a glyph on a rounded, tinted tile (20px in lists, 40px on a record). In
 * lists it is an image named after the module (the incident / service request distinction);
 * the large record icon is decorative by default, since the record's chip already says what
 * it is.
 */
export function ModuleIcon({ module, size = "sm", decorative = size === "lg" }: { module: ModuleKind; size?: "sm" | "lg"; decorative?: boolean }) {
  const m = MODULE_ICON[module];
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": m.label };
  const box = size === "lg" ? "h-12 w-12 rounded-[0.875rem]" : "h-6 w-6 rounded-[0.5rem]";
  return (
    <span
      {...a11y}
      className={cx("inline-flex shrink-0 items-center justify-center", box)}
      style={{ backgroundColor: `color-mix(in oklab, ${m.color} 16%, transparent)`, color: m.color }}
    >
      <m.Icon className={size === "lg" ? "h-6 w-6" : "h-3.5 w-3.5"} strokeWidth={2.1} aria-hidden />
    </span>
  );
}

/**
 * A two-line list cell: icon, reference and the title link on the first line, then
 * "Label : value" facts separated by bars. Only the title is inside the link.
 */
export function RecordCell({
  icon,
  reference,
  title,
  href,
  meta,
  extra,
}: {
  icon?: ReactNode;
  reference: string;
  title: string;
  /** The record's page; left out for a record whose page is gone (one in a trash): the title is plain text. */
  href?: string;
  meta?: { label: string; value: ReactNode }[];
  /** Chips after the title, such as "Known error". */
  extra?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-start gap-2 text-[0.875rem]">
        {icon ? <span className="mt-px flex shrink-0">{icon}</span> : null}
        {reference ? <span className="shrink-0 whitespace-nowrap font-mono text-[0.75rem] leading-5 text-sd-ref">{reference}</span> : null}
        {href ? (
          <Link href={href} className={rowTitleLink}>
            {title}
          </Link>
        ) : (
          <span className="min-w-0 font-semibold text-sd-title">{title}</span>
        )}
        {extra}
      </div>
      {meta?.length ? (
        <div className="mt-0.5 truncate text-[0.8125rem] max-sm:whitespace-normal">
          {meta.map((m, i) => (
            <Fragment key={`${i}-${m.label}`}>
              {i > 0 ? (
                <span aria-hidden className="mx-2 text-slate-300">
                  ·
                </span>
              ) : null}
              <span>
                {/* Read as "Label : value"; shown as a muted label beside its value. */}
                <span className="text-sd-muted">
                  {m.label}
                  <span className="sr-only"> :</span>{" "}
                </span>
                <span className="text-sd-text">{m.value}</span>
              </span>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Task progress as a ring with "40%" and "2/5" beside it; a dash when there are no tasks. */
export function TaskRing({ done, total, percent }: { done: number; total: number; percent?: number }) {
  if (total <= 0) {
    return (
      <span data-blank="" className="text-[0.8125rem] text-sd-muted" title="No tasks">
        -
      </span>
    );
  }
  const pct = Math.round(percent ?? (done / total) * 100);
  const radius = 16;
  const round = 2 * Math.PI * radius;
  const arc = (Math.min(100, Math.max(0, pct)) / 100) * round;
  return (
    <span role="img" aria-label={`${pct}% of tasks done (${done} of ${total})`} className="inline-flex items-center gap-2">
      <svg width={32} height={32} viewBox="0 0 36 36" className="shrink-0" aria-hidden>
        <circle cx={18} cy={18} r={radius} fill="none" strokeWidth={4} className="stroke-slate-200" />
        {/* Rotated so the arc starts at the top and runs clockwise. */}
        {arc > 0 ? <circle cx={18} cy={18} r={radius} fill="none" strokeWidth={4} strokeDasharray={`${arc} ${round}`} transform="rotate(-90 18 18)" className="stroke-indigo-500" /> : null}
      </svg>
      <span className="text-[0.8125rem] leading-4 tabular-nums">
        <span className="block text-sd-text">{pct}%</span>
        <span className="block text-sd-muted">
          {done}/{total}
        </span>
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------------------
// Record kit
// ---------------------------------------------------------------------------------------

export type RecordTab = { key: string; label: string; href: string; badge?: string };

/** A record's tabs: a pill switcher, the current one lifted onto a white pill (and marked as the current page). */
export function RecordTabs({ tabs, current, label = "Sections", more = [], extra }: { tabs: RecordTab[]; current?: string; label?: string; /** Tabs folded under a More menu (a layout setting). */ more?: RecordTab[]; /** After the tabs, such as a link to arrange them. */ extra?: ReactNode }) {
  const inMore = more.find((t) => t.key === current);
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-1 rounded-[0.875rem] bg-sd-bubble p-1">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === current ? "page" : undefined}
          className={cx("rounded-[0.625rem] px-3 py-1.5 text-[0.8125rem] font-semibold", t.key === current ? "bg-white text-indigo-700 shadow-card" : "text-sd-muted hover:text-sd-title")}
        >
          {t.label}
          {t.badge ? <span className="ml-1.5 text-[0.75rem] tabular-nums text-sd-muted">{t.badge}</span> : null}
        </Link>
      ))}
      {more.length ? (
        // Shows the tab chosen from it, so the page always names where you are.
        <details data-menu="more-tabs" className="relative">
          <summary
            aria-label="More tabs"
            className={cx("flex cursor-pointer list-none items-center gap-1 rounded-[0.625rem] px-3 py-1.5 text-[0.8125rem] font-semibold [&::-webkit-details-marker]:hidden", inMore ? "bg-white text-indigo-700 shadow-card" : "text-sd-muted hover:text-sd-title")}
          >
            {inMore ? inMore.label : "More"}
            <ChevronDown className="h-4 w-4" aria-hidden />
          </summary>
          <div className="absolute left-0 top-full z-30 mt-1 min-w-48 rounded-[0.875rem] border border-sd-border bg-white p-1 shadow-pop">
            {more.map((t) => (
              <Link key={t.key} href={t.href} aria-current={t.key === current ? "page" : undefined} className={cx(menuItem, t.key === current && "font-medium text-indigo-700")}>
                {t.label}
                {t.badge ? <span className="ml-1 text-[0.75rem] text-sd-muted">{t.badge}</span> : null}
              </Link>
            ))}
          </div>
        </details>
      ) : null}
      {extra ? <div className="ml-auto px-2">{extra}</div> : null}
    </nav>
  );
}

/** The 26px back arrow at the start of a record's action bar. */
export function BackButton({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={`Back to ${label}`}
      title={`Back to ${label}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sd-muted hover:bg-slate-100 hover:text-sd-title"
    >
      <ChevronLeft className="h-[1.125rem] w-[1.125rem]" aria-hidden />
    </Link>
  );
}

/**
 * The record's joined action buttons: one outline with dividers between the items. Items use
 * the groupItem class (ConfirmButton variant "group" for server actions); a <details> item
 * needs `relative` and its panel the groupPopover class.
 */
export function ActionGroup({ children }: { children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label="Record actions"
      className="inline-flex flex-wrap items-stretch gap-1.5 [&>a]:rounded-md [&>a]:border [&>a]:border-sd-input [&>button]:rounded-md [&>button]:border [&>button]:border-sd-input [&>details>summary]:rounded-md [&>details>summary]:border [&>details>summary]:border-sd-input [&>form>button]:rounded-md [&>form>button]:border [&>form>button]:border-sd-input"
    >
      {children}
    </div>
  );
}

/** The panel of a <details> in the action group (Close, Cancel, Assign), opening to the right. */
export const groupPopover = "absolute left-0 top-full z-30 mt-1.5 w-80 rounded-[0.875rem] border border-sd-border bg-white p-3 shadow-pop";

/** The same panel opening to the left, for the association links at the right edge of the properties card. */
export const assocPopover = "absolute right-0 top-full z-30 mt-1.5 w-80 rounded-[0.875rem] border border-sd-border bg-white p-3 shadow-pop";

/** The "Actions" drop-down at the right of a record's action bar. */
export function ActionsMenu({ children }: { children: ReactNode }) {
  return (
    <details data-menu="actions" className="relative">
      <summary className={cx(groupItem, "rounded-md border border-sd-input")}>
        Actions
        <ChevronDown className="h-3.5 w-3.5 text-sd-muted" aria-hidden />
      </summary>
      <div className="absolute right-0 z-30 mt-1.5 w-max min-w-[13.5rem] max-w-[min(22rem,calc(100vw-2rem))] rounded-[0.875rem] border border-sd-border bg-white p-1 shadow-pop">{children}</div>
    </details>
  );
}

/** A group heading inside the Actions menu ("Notify", "Custom"). */
export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1 pt-2 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">{children}</div>;
}

/** A link row of the Actions menu. Server actions use ConfirmButton variant "menu" instead. */
export function MenuItem({ href, target, children }: { href: string; target?: string; children: ReactNode }) {
  return (
    <Link href={href} target={target} className={menuItem}>
      {children}
    </Link>
  );
}

/** A menu row that opens a small form underneath it (share, forward, merge). `item` names it for the tests. */
export function MenuDisclosure({ item, label, children }: { item: string; label: ReactNode; children: ReactNode }) {
  return (
    <details data-item={item}>
      <summary className={menuItem}>
        {label}
        <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-400 [details[open]>summary>&]:rotate-90" aria-hidden />
      </summary>
      <div className="my-1 w-[20rem] max-w-full rounded-md border border-sd-border bg-sd-panel px-3 py-3">{children}</div>
    </details>
  );
}

/** Two joined arrows to the previous and next record of the list. */
export function PrevNext({ prevHref, nextHref, noun }: { prevHref?: string | null; nextHref?: string | null; noun: string }) {
  const cell = "inline-flex h-8 w-8 items-center justify-center rounded-md";
  return (
    <div className="inline-flex items-stretch gap-0.5">
      {prevHref ? (
        <Link href={prevHref} aria-label={`Previous ${noun}`} title={`Previous ${noun}`} className={cx(cell, "text-sd-muted hover:bg-slate-100 hover:text-sd-title")}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        <span className={cx(cell, "text-slate-300")}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </span>
      )}
      {nextHref ? (
        <Link href={nextHref} aria-label={`Next ${noun}`} title={`Next ${noun}`} className={cx(cell, "text-sd-muted hover:bg-slate-100 hover:text-sd-title")}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        <span className={cx(cell, "text-slate-300")}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </span>
      )}
    </div>
  );
}

/** A bordered chip on the meta line ("Incident", the template name). */
export function MetaChip({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.75rem] font-medium text-sd-text">{children}</span>;
}

/** The thin divider between meta-line items. */
export function MetaSep() {
  return <span aria-hidden className="mx-2 inline-block h-1 w-1 rounded-full bg-slate-300" />;
}

/** "Label : value" on the meta line. */
export function MetaField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span>
      <span className="text-sd-muted">
        {label}
        <span className="sr-only"> :</span>{" "}
      </span>
      {children}
    </span>
  );
}

const panelSummary =
  "flex cursor-pointer list-none items-center gap-1 py-2 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted hover:text-sd-title [&::-webkit-details-marker]:hidden";
const panelChevron = "ml-auto h-3.5 w-3.5 text-slate-400 [details:not([open])>summary>&]:-rotate-90";

/**
 * The properties beside a record, flush in the side column. Rows go in as children; further
 * collapsible sections (PropSection, for example "Associations") go in `sections` so each
 * folds on its own.
 */
export function PropertiesPanel({ title = "Properties", children, sections }: { title?: string; children: ReactNode; sections?: ReactNode }) {
  return (
    <div className="divide-y divide-dashed divide-sd-border rounded-xl bg-white px-4 py-1 shadow-card">
      <details open>
        <summary className={panelSummary}>
          {title}
          <ChevronDown className={panelChevron} aria-hidden />
        </summary>
        <div className="pb-3">{children}</div>
      </details>
      {sections}
    </div>
  );
}

/** A second collapsible section of the properties card. */
export function PropSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details open className="pt-1">
      <summary className={panelSummary}>
        {title}
        <ChevronDown className={panelChevron} aria-hidden />
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  );
}

/**
 * One property: the label (a span) on the left, the value (a div) on the right, so a date and
 * time ("22 Oct 2026, 3:00 pm") fits on one line in the side column.
 */
export function PropRow({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <div className="grid min-h-9 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3">
      <span className="text-[0.8125rem] text-sd-muted">{label}</span>
      {/* Read as "Label: value" by screen readers. Out of flow, so the grid keeps two columns. */}
      <span className="sr-only">: </span>
      <div className="min-w-0 text-[0.8125rem] font-medium text-sd-title">{isBlank(children) ? <span className="font-normal text-slate-400">—</span> : children}</div>
    </div>
  );
}

/** A count in a small box ("0", "1/3"). */
export function CountBox({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-100 px-1.5 text-[0.75rem] font-medium tabular-nums text-sd-text">{children}</span>;
}

/** The small uppercase "Associations" heading of a properties card. */
export function AssocHeading({ children }: { children: ReactNode }) {
  return <h3 className="border-t border-sd-border pt-3 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">{children}</h3>;
}

/** "Associated incidents   4": a label with its count boxed on the right; a link when `href` is set. */
export function AssocCount({ label, count, href }: { label: string; count: number | string; href?: string }) {
  const row = "flex min-h-8 items-center justify-between gap-3 text-[0.8125rem] text-sd-text";
  const body = (
    <>
      <span className="min-w-0">{label}</span>
      <CountBox>{count}</CountBox>
    </>
  );
  return href ? (
    <Link href={href} className={cx(row, "hover:text-indigo-700")}>
      {body}
    </Link>
  ) : (
    <div className={row}>{body}</div>
  );
}

/**
 * An association with its own controls: the label on the left, 13px action links or popovers
 * on the right (a <details data-assoc="…" className="relative"> with the assocPopover panel),
 * and the linked records listed underneath.
 */
export function AssocRow({ label, actions, children }: { label: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="py-1.5">
      <div className="flex min-h-[1.6rem] items-center justify-between gap-3">
        <span className="text-[0.8125rem] text-sd-text">{label}</span>
        {actions ? <div className="flex items-center gap-2 text-[0.8125rem]">{actions}</div> : null}
      </div>
      {children ? <div className="mt-1 space-y-1 text-[0.8125rem]">{children}</div> : null}
    </div>
  );
}

/**
 * The light band under a record's title: the status on the left, its moves on the right. With
 * no moves to show (a record without a life cycle), the right side says so under a
 * "Transitions" heading instead of staying empty; `empty` replaces that line.
 */
export function StatusBand({ status, children, empty }: { status: ReactNode; children?: ReactNode; empty?: ReactNode }) {
  return (
    <div className="flex flex-wrap rounded-[1rem] bg-indigo-50/70">
      <div className="min-w-[8.5rem] shrink-0 rounded-l-[1rem] bg-indigo-100/70 px-4 py-3">
        <div className="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">Status</div>
        <div className="mt-1.5">{status}</div>
      </div>
      <div className="min-w-0 flex-1 px-4 py-3">
        {isBlank(children) ? (
          <>
            <div className="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">Transitions</div>
            <p className="mt-1.5 text-[0.8125rem] text-sd-muted">{empty ?? "No life cycle applies, so the status is changed by editing the record."}</p>
          </>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/** Icons of the stage navigator's section rows, by the section's tab key. */
const SECTION_ICON: Record<string, LucideIcon> = {
  overview: FileText,
  details: FileText,
  planning: ClipboardList,
  cab: Users,
  roles: UserCog,
  stages: NotebookPen,
  links: Network,
  associations: Network,
  changes: Shuffle,
  requests: Ticket,
  problems: Bug,
  sub: GitBranch,
  assets: Monitor,
  cis: Boxes,
  tasks: ListChecks,
  notes: StickyNote,
  time: Clock,
  worklogs: Clock,
  approvals: CircleCheck,
  history: History,
};

/**
 * The left column of a change or release record: the stages in order (done ones ticked, the
 * current one marked as the step) and the record's sections underneath.
 */
export function StageNav({
  stages,
  current,
  sections,
  currentSection,
}: {
  stages: { key: string; label: string; href?: string }[];
  current: string;
  sections: { key: string; label: string; href: string; count?: number | string; icon?: ReactNode }[];
  currentSection?: string;
}) {
  const at = stages.findIndex((s) => s.key === current);
  return (
    <nav aria-label="Stages and sections" className="py-3 text-[0.8125rem]">
      <div className="flex h-8 items-center gap-2 px-4 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">
        <Layers className="h-3.5 w-3.5" aria-hidden />
        Stages
      </div>
      <ol aria-label="Stages">
        {stages.map((s, i) => {
          const state = at < 0 || i > at ? "todo" : i < at ? "done" : "current";
          return (
            <li
              key={s.key}
              aria-current={state === "current" ? "step" : undefined}
              className={cx(
                "relative mx-2 flex h-8 items-center gap-2 rounded-md",
                state === "current" ? "bg-indigo-50 pl-[1.75rem] font-medium text-indigo-700" : "pl-[1.75rem] text-sd-text",
              )}
            >
              <span
                aria-hidden
                className={cx(
                  "absolute top-1/2 flex h-[0.6667rem] w-[0.6667rem] -translate-y-1/2 items-center justify-center rounded-full",
                  "left-[0.6rem]",
                  state === "current" && "bg-indigo-600 ring-4 ring-indigo-600/15",
                  state === "done" && "bg-indigo-600 text-white",
                  state === "todo" && "border border-slate-300",
                )}
              >
                {state === "done" ? <Check className="h-2 w-2" strokeWidth={4} /> : null}
              </span>
              {s.href ? (
                <Link href={s.href} className="hover:underline">
                  {s.label}
                </Link>
              ) : (
                s.label
              )}
            </li>
          );
        })}
      </ol>
      <ul aria-label="Sections" className="mx-2 mt-3 border-t border-sd-border pt-3">
        {sections.map((s) => {
          const Icon = SECTION_ICON[s.key] ?? FileText;
          const on = s.key === currentSection;
          return (
            <li key={s.key}>
              <Link
                href={s.href}
                aria-current={on ? "page" : undefined}
                className={cx("flex h-8 items-center gap-2 rounded-md px-2 text-[0.8125rem]", on ? "bg-slate-100 font-medium text-sd-title" : "text-sd-muted hover:bg-slate-50 hover:text-sd-title")}
              >
                {s.icon ?? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                <span className="min-w-0 truncate">{s.label}</span>
                {s.count !== undefined && s.count !== "" ? <span className="ml-auto rounded-full bg-slate-100 px-1.5 text-[0.75rem] tabular-nums text-sd-text">{s.count}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A titled block of label/value rows, in two columns from small screens up. */
export function DetailSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="border-t border-sd-border pt-5 first:border-0 first:pt-0">
      {title ? <h3 className="mb-2.5 text-[0.875rem] font-semibold text-sd-title">{title}</h3> : null}
      <div className="grid gap-x-10 gap-y-1.5 sm:grid-cols-2">{children}</div>
    </div>
  );
}

/** One label/value row of a DetailSection; an empty value shows as a dash (and is marked for "Hide empty fields"). */
export function DetailRow({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <div data-empty={isBlank(children) ? "" : undefined} className="grid min-h-7 grid-cols-[9rem_minmax(0,1fr)] items-baseline text-[0.8125rem]">
      <span className="pr-3 text-sd-muted">{label}</span>
      <div className="min-w-0 text-sd-text">{isBlank(children) ? "—" : children}</div>
    </div>
  );
}

const conversationPill = "inline-block rounded-full bg-indigo-50 px-3 py-1 text-[0.75rem] font-bold text-indigo-700";

/**
 * A conversation: the pill over its first message (the description) and what follows. The caller
 * loads the messages, so each side shows only what its reader may see. Phase 241: the request's
 * later messages come as day groups (ConversationDay), `after` the description oldest first, or
 * `before` its pill newest first (Phase 240), the description then last.
 */
export function ConversationTimeline({ children, pill = "Description", before, after }: { children: ReactNode; pill?: string; before?: ReactNode; after?: ReactNode }) {
  return (
    <div>
      {before ? <div className="mb-4 space-y-4">{before}</div> : null}
      <span className={conversationPill}>{pill}</span>
      <ol className="mt-4 space-y-4">{children}</ol>
      {after ? <div className="mt-4 space-y-4">{after}</div> : null}
    </div>
  );
}

/** Phase 241: one day of a conversation, under its pill ("Today", "Yesterday", a date); the list is named by it. */
export function ConversationDay({ day, label, children }: { day: string; label: string; children: ReactNode }) {
  const id = `conversation-day-${day}`;
  return (
    <div data-day={day}>
      <h3 id={id} className={conversationPill}>
        {label}
      </h3>
      <ol aria-labelledby={id} className="mt-4 space-y-4">
        {children}
      </ol>
    </div>
  );
}

/**
 * One entry of the conversation: a round icon and a bubble. `mine` puts an entry by the desk on
 * the right, so the requester's side and the team's side read apart; notes are yellow. Phase 241:
 * `foldable` makes the header open and shut the bubble, as the reference's headers do. It starts
 * open; a shut entry keeps its text in the page, out of sight.
 */
export function TimelineEntry({
  icon,
  label,
  note = false,
  mine = false,
  foldable = false,
  header,
  children,
  footer,
}: {
  icon: ReactNode;
  label: string;
  note?: boolean;
  mine?: boolean;
  foldable?: boolean;
  header: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const headClass = cx("mb-1 flex flex-wrap items-center gap-x-1.5 px-1 text-[0.75rem] text-sd-muted", mine && "justify-end");
  const bubble = (
    <div
      className={cx(
        "px-4 py-3",
        note ? "rounded-[1.125rem] border border-amber-200 bg-amber-50" : mine ? "rounded-[1.125rem] rounded-tr-[0.375rem] bg-indigo-50" : "rounded-[1.125rem] rounded-tl-[0.375rem] bg-sd-bubble",
      )}
    >
      <div className="text-[0.875rem] leading-relaxed whitespace-pre-wrap text-sd-text">{children}</div>
      {footer}
    </div>
  );
  return (
    <li className={cx("flex items-start gap-3", mine && "flex-row-reverse")}>
      <span title={label} className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", note ? "bg-amber-100 text-amber-700" : mine ? "bg-indigo-100 text-indigo-700" : "bg-orange-100 text-orange-700")}>
        {icon}
      </span>
      {foldable ? (
        // The header is the summary; the footer's links stay in the body, never inside it.
        <details open data-fold className="group min-w-0 max-w-[85%]">
          <summary className={cx(headClass, "cursor-pointer list-none rounded hover:text-sd-text focus-visible:outline-2 focus-visible:outline-indigo-500 [&::-webkit-details-marker]:hidden")}>
            <ChevronDown className="h-3 w-3 shrink-0 -rotate-90 transition-transform group-open:rotate-0" aria-hidden />
            <span className="sr-only">{label}: </span>
            {header}
          </summary>
          <div className={cx(mine && "flex flex-col items-end")}>{bubble}</div>
        </details>
      ) : (
        <div className={cx("min-w-0 max-w-[85%]", mine && "flex flex-col items-end")}>
          <div className={headClass}>
            <span className="sr-only">{label}: </span>
            {header}
          </div>
          {bubble}
        </div>
      )}
    </li>
  );
}

/**
 * The reference's record page: the action bar on the grey canvas, then a white record card
 * (title block, band, tabs, content; an optional stage navigator on its left) with the
 * properties beside it.
 */
export function RecordScreen({
  actions,
  menu,
  prevNext,
  icon,
  reference,
  title,
  badges,
  titleRight,
  meta,
  heading,
  band,
  nav,
  tabs,
  moreTabs,
  tabsExtra,
  current,
  children,
  aside,
}: {
  actions: ReactNode;
  /** The Actions menu and other right-hand buttons of the bar. */
  menu?: ReactNode;
  /** PrevNext, at the right end of the bar. */
  prevNext?: ReactNode;
  /** Usually <ModuleIcon size="lg">. */
  icon?: ReactNode;
  reference?: string;
  title: string;
  badges?: ReactNode;
  /** At the right end of the title row (Reply all, Add note). */
  titleRight?: ReactNode;
  meta?: ReactNode;
  /** A heading over the tabs, such as the current stage. */
  heading?: ReactNode;
  /** A band under the title, such as the StatusBand. */
  band?: ReactNode;
  /** A left column inside the card, such as the StageNav. */
  nav?: ReactNode;
  tabs?: RecordTab[];
  /** Tabs under the More menu, and something after the tabs (see RecordTabs). */
  moreTabs?: RecordTab[];
  tabsExtra?: ReactNode;
  current?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {/* The action bar on the canvas: back, the record's actions, then its menu and previous / next. */}
      <div className="flex flex-wrap items-center gap-2">
        {actions}
        {menu || prevNext ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {menu}
            {prevNext}
          </div>
        ) : null}
      </div>
      {/* One column may be no wider than the page: the side panel would widen a phone's (Phase 392). */}
      <div className={cx("grid grid-cols-1 items-start gap-4", aside ? "lg:grid-cols-[minmax(0,1fr)_22rem]" : null)}>
        {/* A plain div, not Card: tests find a stage note's own card by div.rounded-lg. */}
        <div className={cx("min-w-0 rounded-xl bg-white shadow-card", nav ? "grid grid-cols-1 lg:grid-cols-[13rem_minmax(0,1fr)]" : null)}>
          {nav ? <div className="min-w-0 border-b border-sd-border lg:border-b-0 lg:border-r">{nav}</div> : null}
          <div className="min-w-0">
            <div className="flex items-start gap-4 px-5 pt-6 md:px-7">
              {icon}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  {reference ? <span className="font-mono text-[0.875rem] leading-8 text-sd-ref">{reference}</span> : null}
                  <h1 className="text-[1.625rem] font-extrabold leading-9 tracking-[-0.025em] text-sd-title">{title}</h1>
                  {badges}
                  {titleRight ? <div className="ml-auto flex items-center gap-2">{titleRight}</div> : null}
                </div>
                {meta ? <div className="mt-1.5 flex flex-wrap items-center gap-y-1 text-[0.8125rem] text-sd-text">{meta}</div> : null}
              </div>
            </div>
            {heading ? <h2 className="mt-4 px-5 text-[1rem] font-bold text-sd-title md:px-7">{heading}</h2> : null}
            {band ? <div className="mx-5 mt-4 md:mx-7">{band}</div> : null}
            {tabs?.length ? (
              <div className="mt-4 px-5 md:px-7">
                <RecordTabs tabs={tabs} current={current} more={moreTabs} extra={tabsExtra} />
              </div>
            ) : null}
            <div className="space-y-5 px-5 py-6 md:px-7">{children}</div>
          </div>
        </div>
        {aside ? <aside className="space-y-4">{aside}</aside> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Forms and tree pages
// ---------------------------------------------------------------------------------------

/**
 * The reference's form page: a white panel with a header bar (back arrow, title, template
 * picker); the footer holds the buttons.
 */
export function FormScreen({
  title,
  subtitle,
  right,
  back,
  template,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  /** Where the back arrow before the title leads (the list or the record). */
  back?: string;
  /** "Select template" at the right of the header; choosing one reloads the page with ?template=. */
  template?: {
    options: { id: string; name: string }[];
    current?: string;
    /** Other query parameters to keep when the template changes. */
    keep?: Record<string, string>;
    /** A line under the header about the chosen template. */
    hint?: ReactNode;
    /** The label of a "no template" choice; without it there is none. */
    noneLabel?: string;
  };
  children: ReactNode;
}) {
  const picker = template?.options.length ? template : null;
  return (
    <div className="flex min-h-[calc(100dvh-7rem)] flex-col rounded-xl bg-white shadow-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-sd-border px-4 py-4 md:px-7">
        {back ? (
          <Link
            href={back}
            aria-label="Back"
            title="Back"
            className="-ml-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-sd-muted hover:bg-slate-100 hover:text-sd-title"
          >
            <ArrowLeft className="h-[1.125rem] w-[1.125rem]" aria-hidden />
          </Link>
        ) : null}
        <div className="min-w-0">
          <h1 className="text-[1.375rem] font-extrabold leading-8 tracking-[-0.02em] text-sd-title">{title}</h1>
          {subtitle ? <p className="text-[0.8125rem] text-sd-muted">{subtitle}</p> : null}
        </div>
        {picker || right ? (
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
            {picker ? <FormTemplatePicker options={picker.options} current={picker.current} keep={picker.keep} noneLabel={picker.noneLabel} /> : null}
            {right}
          </div>
        ) : null}
      </div>
      {template?.hint ? <div className="px-4 pt-3 text-[0.8125rem] text-sd-muted md:px-7">{template.hint}</div> : null}
      <div className="flex-1 px-4 py-6 md:px-7">{children}</div>
    </div>
  );
}

/** The sticky footer bar of a form: put the SubmitButton and a Cancel link inside. */
export function FormFooter({ children }: { children: ReactNode }) {
  return <div className="sticky bottom-0 z-10 -mx-4 mt-8 flex flex-wrap items-center gap-2 rounded-b-xl border-t border-sd-border bg-sd-surface/95 px-4 py-3 backdrop-blur-sm md:-mx-7 md:px-7">{children}</div>;
}

/**
 * A page with a tree on the left (asset types, CI types, Setup) and the content beside it.
 * `tree` is usually a TreePanel; the content is usually a ListScreen with `embedded`.
 */
export function TreeScreen({ tree, children }: { tree: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-[calc(100dvh-7rem)] flex-col gap-4 md:flex-row md:items-start">
      <aside className="sd-scroll w-full shrink-0 rounded-xl bg-white py-2 shadow-card md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)] md:w-[16rem] md:overflow-y-auto">
        {tree}
      </aside>
      <div className="min-h-[calc(100dvh-7rem)] min-w-0 flex-1 rounded-xl bg-white shadow-card">{children}</div>
    </div>
  );
}
