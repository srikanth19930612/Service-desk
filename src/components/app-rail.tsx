"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import {
  BookOpen,
  Briefcase,
  ChartColumn,
  CircleCheck,
  Ellipsis,
  House,
  ListChecks,
  Monitor,
  Network,
  Repeat,
  Rocket,
  Settings,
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
  "/admin": Settings,
};

export type RailItem = { href: string; label: string };

function isCurrent(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function RailLink({ item, current }: { item: RailItem; current: boolean }) {
  const Icon = ICONS[item.href] ?? Ticket;
  return (
    <Link
      href={item.href}
      aria-current={current ? "page" : undefined}
      className={`flex h-14 w-[72px] shrink-0 flex-col items-center justify-center gap-1 text-[11px] leading-none text-white/90 hover:bg-white/10 hover:text-white md:h-[64px] ${current ? "bg-sd-rail-active text-white" : ""}`}
    >
      <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
      <span className="max-w-[68px] truncate">{item.label}</span>
    </Link>
  );
}

/**
 * The module rail: a dark column of icons on the left (a horizontal strip on phones). The
 * "More" entry opens the modules the person moved out of the main list.
 */
export function AppRail({ main, more, isAdmin }: { main: RailItem[]; more: RailItem[]; isAdmin: boolean }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Modules"
      className="fixed inset-x-0 top-0 z-40 flex h-14 overflow-x-auto bg-sd-rail md:inset-y-0 md:right-auto md:h-auto md:w-[72px] md:flex-col md:overflow-y-auto md:overflow-x-hidden"
    >
      {main.map((item) => (
        <RailLink key={item.href} item={item} current={isCurrent(pathname, item.href)} />
      ))}
      {more.length ? (
        <details className="relative shrink-0 md:static">
          <summary className="flex h-14 w-[72px] cursor-pointer list-none flex-col items-center justify-center gap-1 text-[11px] leading-none text-white/90 hover:bg-white/10 hover:text-white md:h-[64px]">
            <Ellipsis className="h-5 w-5" strokeWidth={1.75} aria-hidden />
            <span>More</span>
          </summary>
          <div className="absolute left-0 top-14 z-50 min-w-44 rounded-md border border-sd-border bg-white py-1 shadow-lg md:left-[72px] md:top-auto md:-mt-16">
            {more.map((item) => (
              <Link key={item.href} href={item.href} className="block px-3 py-1.5 text-[13px] text-slate-700 hover:bg-slate-50">
                {item.label}
              </Link>
            ))}
          </div>
        </details>
      ) : null}
      {isAdmin ? (
        <div className="md:mt-auto">
          <RailLink item={{ href: "/admin", label: "Admin" }} current={isCurrent(pathname, "/admin")} />
        </div>
      ) : null}
    </nav>
  );
}
