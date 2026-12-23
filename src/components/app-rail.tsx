"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import {
  AlarmClock,
  BookOpen,
  Briefcase,
  ChartColumn,
  CircleCheck,
  Ellipsis,
  House,
  KeyRound,
  Link2,
  ListChecks,
  Megaphone,
  Menu,
  Monitor,
  Plus,
  Network,
  Repeat,
  Rocket,
  ShoppingCart,
  Ticket,
  TriangleAlert,
  Users,
  X,
  type LucideProps,
} from "lucide-react";

type Icon = ComponentType<LucideProps>;
const ICONS: Record<string, Icon> = {
  "/": House,
  "/requests": Ticket,
  "/approvals": CircleCheck,
  "/activities": ListChecks,
  "/requesters": Users,
  "/problems": TriangleAlert,
  "/changes": Repeat,
  "/releases": Rocket,
  "/solutions": BookOpen,
  "/assets": Monitor,
  "/cmdb": Network,
  "/passwords": KeyRound,
  "/reports": ChartColumn,
  "/operations": Briefcase,
};

/** The sidebar's groups, by module. Modules outside these (and any custom order that splits a group) show without headings. */
const GROUP_OF: Record<string, string> = {
  "/": "Service desk",
  "/requests": "Service desk",
  "/approvals": "Service desk",
  "/activities": "Service desk",
  "/requesters": "Service desk",
  "/problems": "Service management",
  "/changes": "Service management",
  "/releases": "Service management",
  "/solutions": "Knowledge and assets",
  "/assets": "Knowledge and assets",
  "/cmdb": "Knowledge and assets",
  "/passwords": "Knowledge and assets",
  "/reports": "Insight and operations",
  "/operations": "Insight and operations",
};

export type RailIcon =
  | "house"
  | "chart"
  | "ticket"
  | "cart"
  | "book"
  | "monitor"
  | "check"
  | "megaphone"
  | "alarm"
  | "repeat"
  | "briefcase"
  | "link";
const RAIL_ICON: Record<RailIcon, Icon> = {
  house: House,
  chart: ChartColumn,
  ticket: Ticket,
  cart: ShoppingCart,
  book: BookOpen,
  monitor: Monitor,
  check: CircleCheck,
  megaphone: Megaphone,
  alarm: AlarmClock,
  repeat: Repeat,
  briefcase: Briefcase,
  link: Link2,
};

/**
 * One module. Without `icon` the icon follows the console's href; `exact` marks it current
 * only on its own page, `also` on further pages, and `count` puts a count beside it.
 */
export type RailItem = {
  href: string;
  label: string;
  icon?: RailIcon;
  exact?: boolean;
  also?: string[];
  count?: number;
};

export function isCurrent(pathname: string, item: RailItem) {
  const within = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (item.also?.some(within)) return true;
  if (item.exact) return pathname === item.href;
  return item.href === "/" ? pathname === "/" : within(item.href);
}

export const railIcon = (item: RailItem): Icon =>
  (item.icon && RAIL_ICON[item.icon]) ?? ICONS[item.href] ?? Ticket;

/** Each module's colour: its icon sits on a tile of that colour, so the menu reads at a glance. */
const MODULE_COLOUR: Record<string, string> = {
  "/": "oklch(55% 0.25 285)",
  "/requests": "oklch(60% 0.19 258)",
  "/approvals": "oklch(64% 0.16 155)",
  "/activities": "oklch(72% 0.17 65)",
  "/requesters": "oklch(60% 0.12 205)",
  "/problems": "oklch(62% 0.22 25)",
  "/changes": "oklch(58% 0.23 300)",
  "/releases": "oklch(66% 0.2 350)",
  "/solutions": "oklch(73% 0.16 85)",
  "/assets": "oklch(65% 0.13 185)",
  "/cmdb": "oklch(62% 0.13 220)",
  "/passwords": "oklch(56% 0.12 160)",
  "/reports": "oklch(58% 0.2 270)",
  "/operations": "oklch(60% 0.14 45)",
  house: "oklch(55% 0.25 285)",
  ticket: "oklch(60% 0.19 258)",
  cart: "oklch(64% 0.16 155)",
  book: "oklch(73% 0.16 85)",
  monitor: "oklch(65% 0.13 185)",
  check: "oklch(64% 0.16 155)",
  megaphone: "oklch(66% 0.2 350)",
  alarm: "oklch(72% 0.17 65)",
  repeat: "oklch(58% 0.23 300)",
  briefcase: "oklch(60% 0.14 45)",
  link: "oklch(56% 0.03 292)",
};
export const railColour = (item: RailItem) =>
  (item.icon && MODULE_COLOUR[item.icon]) ??
  MODULE_COLOUR[item.href] ??
  "oklch(56% 0.03 292)";

/** The menu's shape (Sidebar, Compact sidebar, Top navigation) and background (Dark menu, Light menu). */
export type RailVariant = "sidebar" | "lite" | "topbar";
export type RailTone = "charcoal" | "white";

/** Colours of the menu, its entries and the current entry, per background. */
const TONE = {
  charcoal: {
    bar: "bg-sd-ink text-sd-ink-fg border-sd-ink-line",
    item: "text-sd-ink-fg/85 hover:bg-sd-ink-hover hover:text-sd-ink-fg",
    current: "bg-sd-ink-current text-sd-ink-fg font-bold",
    heading: "text-sd-ink-muted",
    count: "bg-sd-coral text-white",
  },
  white: {
    bar: "bg-sd-nav text-sd-nav-fg border-sd-nav-line",
    item: "text-sd-nav-fg hover:bg-sd-nav-hover",
    current: "bg-sd-nav-current text-sd-title font-bold",
    heading: "text-sd-nav-muted",
    count: "bg-sd-coral text-white",
  },
} as const;

/**
 * An entry's box per shape. In the phone drawer every shape is a full-width row; from the md
 * breakpoint the sidebar shows icon and label in a row, the compact one only the icon (the
 * label is its name and tooltip) and the top navigation an underlined tab. The label needs a line
 * of its own height: it clips what is too long, and would clip the tails of g, p and q as well.
 */
const SHAPE = {
  sidebar: {
    link: "h-11 gap-3 rounded-[0.875rem] px-2 text-[0.875rem] font-medium",
    label: "truncate leading-5",
  },
  lite: {
    link: "h-11 gap-3 rounded-[0.875rem] px-2 text-[0.875rem] font-medium md:h-11 md:w-11 md:justify-center md:px-0",
    label: "truncate leading-5 md:sr-only",
  },
  topbar: {
    link: "h-11 gap-3 rounded-[0.875rem] px-2 text-[0.875rem] font-medium md:h-9 md:gap-2 md:rounded-[0.75rem] md:pl-1 md:pr-3",
    label: "truncate leading-5",
  },
} as const;

function RailLink({
  item,
  current,
  variant,
  tone,
}: {
  item: RailItem;
  current: boolean;
  variant: RailVariant;
  tone: RailTone;
}) {
  const Icon =
    (item.icon && RAIL_ICON[item.icon]) ?? ICONS[item.href] ?? Ticket;
  const count = item.count ?? 0;
  const colour = railColour(item);
  return (
    <Link
      href={item.href}
      aria-current={current ? "page" : undefined}
      title={variant === "lite" ? item.label : undefined}
      className={`relative flex shrink-0 items-center leading-none ${SHAPE[variant].link} ${TONE[tone].item} ${current ? TONE[tone].current : ""}`}
    >
      <span
        aria-hidden
        className={`flex shrink-0 items-center justify-center rounded-[0.625rem] ${variant === "topbar" ? "h-7 w-7 md:h-7 md:w-7" : "h-8 w-8"}`}
        style={{
          backgroundColor: `color-mix(in oklab, ${colour} ${tone === "charcoal" ? 28 : 15}%, transparent)`,
          color:
            tone === "charcoal"
              ? `color-mix(in oklab, ${colour} 55%, white)`
              : colour,
        }}
      >
        <Icon className="h-[1.0625rem] w-[1.0625rem]" strokeWidth={2.1} />
      </span>
      <span className={SHAPE[variant].label}>{item.label}</span>
      {count > 0 ? (
        <span
          aria-hidden
          className={`ml-auto min-w-6 rounded-full px-2 text-center text-[0.6875rem] font-bold leading-5 tabular-nums ${
            variant === "lite"
              ? "md:absolute md:-right-1 md:-top-1 md:ml-0 md:min-w-5 md:px-1.5 md:leading-5"
              : ""
          } ${TONE[tone].count}`}
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
      {count > 0 ? <span className="sr-only">, {count} waiting</span> : null}
    </Link>
  );
}

/**
 * Near the bottom of the window the More menu moves up so all of it stays in view (it scrolls
 * inside when it is taller than the window).
 */
function keepMenuInView(e: SyntheticEvent<HTMLDetailsElement>) {
  const details = e.currentTarget;
  const menu = details.querySelector<HTMLElement>("[data-more-menu]");
  if (!menu) return;
  menu.style.removeProperty("--more-shift");
  if (!details.open || !window.matchMedia("(min-width: 48rem)").matches) return;
  const below = menu.getBoundingClientRect().bottom - (window.innerHeight - 8);
  if (below > 0)
    menu.style.setProperty(
      "--more-shift",
      `${-Math.min(below, details.getBoundingClientRect().top - 8)}px`,
    );
}

/** Groups the entries for headings when each group is one unbroken run; otherwise one untitled group. */
function grouped(
  items: RailItem[],
): { title: string | null; items: RailItem[] }[] {
  const runs: { title: string | null; items: RailItem[] }[] = [];
  for (const item of items) {
    const g = GROUP_OF[item.href] ?? null;
    const last = runs[runs.length - 1];
    if (last && last.title === g) last.items.push(item);
    else runs.push({ title: g, items: [item] });
  }
  const titles = runs.map((r) => r.title);
  const clean =
    titles.every((t) => t !== null) && new Set(titles).size === titles.length;
  return clean ? runs : [{ title: null, items }];
}

/**
 * The module menu. Sidebar: a labelled column on the left, in groups. Compact: a column of
 * icons. Top navigation: a row of tabs under the top bar. On phones every shape becomes a
 * drawer opened from the top bar's menu button. The "More" entry opens the modules the
 * person moved out of the main list. `brand` heads the sidebar; `footer` sits at its foot.
 */
export function AppRail({
  main,
  more,
  variant = "sidebar",
  tone = "charcoal",
  brand,
  cta,
  footer,
}: {
  main: RailItem[];
  more: RailItem[];
  variant?: RailVariant;
  tone?: RailTone;
  brand?: ReactNode;
  /** The big button under the brand (raise a request), when the person may use it. */
  cta?: { href: string; label: string };
  footer?: ReactNode;
}) {
  const pathname = usePathname();
  // The phone drawer is open on the page it was opened on, so a navigation closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (next: boolean | ((was: boolean) => boolean)) =>
    setOpenOn(
      (typeof next === "function" ? next(open) : next) ? pathname : null,
    );
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenOn(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const top = variant === "topbar";
  const lite = variant === "lite";
  const t = TONE[tone];
  // Phones: a drawer from the left. Wide screens: a floating card down the left, a narrow one of
  // icons, or a floating bar under the top bar.
  const panel = top
    ? "md:left-4 md:right-4 md:top-16 md:bottom-auto md:h-14 md:w-auto md:flex-row md:items-center md:rounded-[1.125rem] md:px-2 md:py-0"
    : lite
      ? "md:left-3 md:top-3 md:bottom-3 md:w-[4.25rem] md:items-center md:rounded-[1.375rem] md:px-2"
      : "md:left-3 md:top-3 md:bottom-3 md:w-60 md:rounded-[1.375rem]";
  const groups = top || lite ? [{ title: null, items: main }] : grouped(main);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="module-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        className="fixed left-2 top-2.5 z-50 flex h-10 w-10 items-center justify-center rounded-[0.75rem] bg-white text-sd-muted shadow-card hover:text-sd-title md:hidden"
      >
        {open ? (
          <X className="h-5 w-5" aria-hidden />
        ) : (
          <Menu className="h-5 w-5" aria-hidden />
        )}
      </button>
      {open ? (
        <div
          aria-hidden
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <div
        id="module-menu"
        data-open={open ? "" : undefined}
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] flex-col rounded-r-[1.375rem] px-3 py-4 shadow-pop ${open ? "flex" : "hidden"} md:flex md:z-40 md:shadow-card ${t.bar} ${panel}`}
      >
        {brand && !top ? (
          <div
            className={`mb-4 flex h-9 shrink-0 items-center ${lite ? "md:justify-center" : "px-1.5"}`}
          >
            {brand}
          </div>
        ) : null}
        {cta && !top ? (
          <Link
            href={cta.href}
            title={lite ? cta.label : undefined}
            className={`mb-4 flex h-11 shrink-0 items-center justify-center gap-2 rounded-[0.875rem] bg-indigo-600 text-[0.875rem] font-bold text-white shadow-[0_8px_18px_-8px_var(--color-indigo-500)] hover:bg-indigo-700 ${lite ? "md:w-11" : ""}`}
          >
            <Plus
              className="h-[1.125rem] w-[1.125rem] shrink-0"
              strokeWidth={2.6}
              aria-hidden
            />
            <span className={lite ? "md:sr-only" : ""}>{cta.label}</span>
          </Link>
        ) : null}
        <nav
          aria-label="Modules"
          data-nav={variant}
          data-nav-bg={tone}
          className={`flex min-h-0 flex-1 flex-col ${top ? "md:flex-row md:items-center md:gap-1" : ""} ${lite ? "md:items-center" : ""}`}
        >
          {/* Only the list scrolls; More sits outside the scrolling box, so its menu is never clipped. */}
          <div
            className={`sd-scroll flex min-h-0 flex-col gap-1 overflow-y-auto ${top ? "md:min-w-0 md:flex-1 md:flex-row md:items-center md:overflow-x-auto md:overflow-y-hidden" : "md:flex-1"} ${lite ? "md:items-center" : ""}`}
          >
            {groups.map((g, gi) => (
              <div
                key={`${gi}-${g.title}`}
                className={`flex flex-col gap-1 ${top ? "md:flex-row md:gap-1" : ""} ${lite ? "md:items-center" : ""} ${gi > 0 ? "mt-3" : ""}`}
              >
                {g.title ? (
                  <div
                    className={`px-2.5 pb-1 text-[0.6875rem] font-bold uppercase tracking-[0.09em] ${t.heading}`}
                  >
                    {g.title}
                  </div>
                ) : null}
                {g.items.map((item) => (
                  <RailLink
                    key={item.href}
                    item={item}
                    current={isCurrent(pathname, item)}
                    variant={variant}
                    tone={tone}
                  />
                ))}
              </div>
            ))}
          </div>
          {more.length ? (
            <details
              data-menu="more"
              className={`relative mt-1 shrink-0 ${top ? "md:mt-0" : ""}`}
              onToggle={top ? undefined : keepMenuInView}
            >
              <summary
                title={lite ? "More" : undefined}
                className={`flex cursor-pointer list-none items-center leading-none [&::-webkit-details-marker]:hidden ${SHAPE[variant].link} ${t.item}`}
              >
                <span
                  aria-hidden
                  className={`flex shrink-0 items-center justify-center rounded-[0.625rem] ${tone === "charcoal" ? "bg-white/10" : "bg-slate-100"} ${top ? "h-7 w-7" : "h-8 w-8"}`}
                >
                  <Ellipsis
                    className="h-[1.0625rem] w-[1.0625rem]"
                    strokeWidth={2.1}
                  />
                </span>
                <span className={SHAPE[variant].label}>More</span>
              </summary>
              <div
                data-more-menu
                className={`z-50 mt-1 max-h-[calc(100dvh-4.5rem)] min-w-52 overflow-y-auto rounded-[0.875rem] border border-sd-border bg-white p-1.5 text-sd-text shadow-pop md:absolute md:mt-0 ${
                  top
                    ? "md:right-0 md:top-12"
                    : `md:top-[var(--more-shift,0px)] md:max-h-[calc(100dvh-1rem)] ${lite ? "md:left-14" : "md:left-[calc(100%+0.75rem)]"}`
                }`}
              >
                {more.map((item, i) => (
                  <Link
                    key={`${i}-${item.href}`}
                    href={item.href}
                    className="flex items-center gap-2 rounded-[0.625rem] px-3 py-2 text-[0.8125rem] font-medium text-sd-text hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </details>
          ) : null}
        </nav>
        {footer && !top ? (
          <div className="mt-auto shrink-0 pt-3">{footer}</div>
        ) : null}
      </div>
    </>
  );
}
