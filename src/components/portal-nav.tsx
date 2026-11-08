"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isCurrent, railIcon, type RailItem } from "@/components/app-rail";

/**
 * The portal's module tabs: a row of links under the portal's top bar (it scrolls sideways on
 * phones) with a "More" menu at its end, outside the scrolling row so the menu is never
 * clipped by it.
 */
export function PortalNav({ main, more }: { main: RailItem[]; more: RailItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Modules" className="flex items-center gap-1.5 px-3 pb-3 md:px-6">
      <div className="sd-scroll flex min-w-0 items-center gap-1.5 overflow-x-auto py-1">
        {main.map((item) => {
          const Icon = railIcon(item);
          const on = isCurrent(pathname, item);
          const count = item.count ?? 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? "page" : undefined}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-[0.75rem] px-3.5 text-[0.875rem] font-semibold ${on ? "bg-sd-title text-sd-canvas" : "bg-white text-sd-text shadow-card hover:text-indigo-700"}`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
              {item.label}
              {count > 0 ? (
                <span aria-hidden className="rounded-full bg-sd-coral px-2 text-[0.6875rem] font-bold leading-5 text-white tabular-nums">
                  {count > 99 ? "99+" : count}
                </span>
              ) : null}
              {count > 0 ? <span className="sr-only">, {count} waiting</span> : null}
            </Link>
          );
        })}
      </div>
      {more.length ? (
        <details data-menu="more" className="relative flex shrink-0">
          <summary className="flex h-10 cursor-pointer list-none items-center gap-1 rounded-[0.75rem] bg-white px-3.5 text-[0.875rem] font-semibold text-sd-text shadow-card hover:text-indigo-700 [&::-webkit-details-marker]:hidden">
            More
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          </summary>
          <div data-more-menu className="absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-8rem)] min-w-52 overflow-y-auto rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
            {more.map((item, i) => (
              <Link key={`${i}-${item.href}`} href={item.href} className="block rounded-[0.625rem] px-3 py-2 text-[0.8125rem] font-medium text-sd-text hover:bg-indigo-50 hover:text-indigo-700">
                {item.label}
              </Link>
            ))}
          </div>
        </details>
      ) : null}
    </nav>
  );
}
