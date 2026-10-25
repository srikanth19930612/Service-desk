"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, SyntheticEvent } from "react";
import {
  AlarmClock,
  BookOpen,
  Briefcase,
  ChartColumn,
  CircleCheck,
  Ellipsis,
  House,
  Link2,
  ListChecks,
  Megaphone,
  Monitor,
  Network,
  Repeat,
  Rocket,
  ShoppingCart,
  Ticket,
  TriangleAlert,
  type LucideProps,
} from "lucide-react";

type Icon = ComponentType<LucideProps>;
const ICONS: Record<string, Icon> = {
  "/": House,
  "/requests": Ticket,
  "/approvals": CircleCheck,
  "/activities": ListChecks,
  "/problems": TriangleAlert,
  "/changes": Repeat,
  "/releases": Rocket,
  "/solutions": BookOpen,
  "/assets": Monitor,
  "/cmdb": Network,
  "/reports": ChartColumn,
  "/operations": Briefcase,
};

export type RailIcon = "house" | "ticket" | "cart" | "book" | "monitor" | "check" | "megaphone" | "alarm" | "link";
const RAIL_ICON: Record<RailIcon, Icon> = {
  house: House,
  ticket: Ticket,
  cart: ShoppingCart,
  book: BookOpen,
  monitor: Monitor,
  check: CircleCheck,
  megaphone: Megaphone,
  alarm: AlarmClock,
  link: Link2,
};

/**
 * One module. Without `icon` the icon follows the console's href; `exact` marks it current
 * only on its own page, `also` on further pages, and `count` puts a badge on the icon.
 */
export type RailItem = { href: string; label: string; icon?: RailIcon; exact?: boolean; also?: string[]; count?: number };

function isCurrent(pathname: string, item: RailItem) {
  const within = (p: string) => pathname === p || pathname.startsWith(`${p}/`);
  if (item.also?.some(within)) return true;
  if (item.exact) return pathname === item.href;
  return item.href === "/" ? pathname === "/" : within(item.href);
}

/** The menu's shape (the reference's Sidebar, Sidebar lite and Topbar) and background. */
export type RailVariant = "sidebar" | "lite" | "topbar";
export type RailTone = "charcoal" | "white";

/** Colours of the menu, its entries and the current entry, per background. */
const TONE = {
  charcoal: { bar: "bg-sd-rail", item: "text-white/90 hover:bg-white/10 hover:text-white", current: "bg-sd-rail-active text-white" },
  white: { bar: "bg-white border-sd-border", item: "text-slate-600 hover:bg-slate-100 hover:text-sd-title", current: "bg-indigo-50 text-indigo-700" },
} as const;

/**
 * An entry's box per shape. On phones every shape is the same strip along the top; from the
 * md breakpoint the sidebar shows icon and label, the lite one only the icon (the label is its
 * name and tooltip) and the top bar puts the label beside the icon.
 */
const SHAPE = {
  sidebar: { link: "h-14 w-[72px] flex-col gap-1 text-[11px] md:h-[64px]", label: "max-w-[68px] truncate" },
  lite: { link: "h-14 w-[72px] flex-col gap-1 text-[11px] md:h-12 md:w-14", label: "max-w-[68px] truncate md:sr-only" },
  topbar: { link: "h-14 w-[72px] flex-col gap-1 text-[11px] md:h-12 md:w-auto md:flex-row md:gap-1.5 md:px-3 md:text-[0.8667rem]", label: "max-w-[68px] truncate md:max-w-none" },
} as const;

function RailLink({ item, current, variant, tone }: { item: RailItem; current: boolean; variant: RailVariant; tone: RailTone }) {
  const Icon = (item.icon && RAIL_ICON[item.icon]) ?? ICONS[item.href] ?? Ticket;
  const count = item.count ?? 0;
  return (
    <Link
      href={item.href}
      aria-current={current ? "page" : undefined}
      title={variant === "lite" ? item.label : undefined}
      className={`relative flex shrink-0 items-center justify-center leading-none ${SHAPE[variant].link} ${TONE[tone].item} ${current ? TONE[tone].current : ""}`}
    >
      <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
      {count > 0 ? (
        <span aria-hidden className="absolute right-[1rem] top-[0.4rem] min-w-[1.0667rem] rounded-full bg-amber-400 px-[0.2667rem] text-center text-[0.6667rem] font-semibold leading-[1.0667rem] text-sd-rail">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
      <span className={SHAPE[variant].label}>{item.label}</span>
      {count > 0 ? <span className="sr-only">, {count} waiting</span> : null}
    </Link>
  );
}

/**
 * On wide screens the More menu opens beside its button; near the bottom of the window it moves
 * up so all of it stays in view (it scrolls inside when it is taller than the window).
 */
function keepMenuInView(e: SyntheticEvent<HTMLDetailsElement>) {
  const details = e.currentTarget;
  const menu = details.querySelector<HTMLElement>("[data-more-menu]");
  if (!menu) return;
  menu.style.removeProperty("--more-shift");
  if (!details.open || !window.matchMedia("(min-width: 48rem)").matches) return;
  const below = menu.getBoundingClientRect().bottom - (window.innerHeight - 8);
  if (below > 0) menu.style.setProperty("--more-shift", `${-Math.min(below, details.getBoundingClientRect().top - 8)}px`);
}

/**
 * The module rail: a dark column of icons on the left (a horizontal strip on phones). The
 * "More" entry opens the modules the person moved out of the main list. Setup is the gear in
 * the top bar. Only the main list scrolls when it does not fit: More sits outside the
 * scrolling box, so its menu is never clipped by it. On phones the menu hangs from the strip's
 * right edge; on wide screens it opens beside the button.
 */
export function AppRail({ main, more, variant = "sidebar", tone = "charcoal" }: { main: RailItem[]; more: RailItem[]; variant?: RailVariant; tone?: RailTone }) {
  const pathname = usePathname();
  const top = variant === "topbar";
  // The bar: a column on the left (72px, or 56px for the lite one), or a row along the top.
  const bar = top
    ? "md:h-12 md:border-b"
    : `md:inset-y-0 md:right-auto md:h-auto md:flex-col md:border-r ${variant === "lite" ? "md:w-14" : "md:w-[72px]"}`;
  const list = top ? "md:flex-1" : "md:min-h-0 md:flex-col md:overflow-y-auto md:overflow-x-hidden";
  // The More menu opens beside a sidebar, or drops down from the top bar.
  const menu = top ? "md:right-0 md:top-12" : `md:right-auto md:top-[var(--more-shift,0px)] md:max-h-[calc(100dvh-1rem)] ${variant === "lite" ? "md:left-14" : "md:left-[72px]"}`;
  return (
    <nav aria-label="Modules" data-nav={variant} data-nav-bg={tone} className={`fixed inset-x-0 top-0 z-40 flex h-14 ${TONE[tone].bar} ${bar}`}>
      <div className={`flex min-w-0 overflow-x-auto ${list}`}>
        {main.map((item) => (
          <RailLink key={item.href} item={item} current={isCurrent(pathname, item)} variant={variant} tone={tone} />
        ))}
      </div>
      {more.length ? (
        <details data-menu="more" className="shrink-0 md:relative" onToggle={top ? undefined : keepMenuInView}>
          <summary title={variant === "lite" ? "More" : undefined} className={`flex cursor-pointer list-none items-center justify-center leading-none ${SHAPE[variant].link} ${TONE[tone].item}`}>
            <Ellipsis className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
            <span className={SHAPE[variant].label}>More</span>
          </summary>
          <div
            data-more-menu
            className={`absolute right-0 top-14 z-50 max-h-[calc(100dvh-4.5rem)] min-w-44 overflow-y-auto rounded-md border border-sd-border bg-white py-1 shadow-lg ${menu}`}
          >
            {more.map((item, i) => (
              <Link key={`${i}-${item.href}`} href={item.href} className="block px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50">
                {item.label}
              </Link>
            ))}
          </div>
        </details>
      ) : null}
    </nav>
  );
}
