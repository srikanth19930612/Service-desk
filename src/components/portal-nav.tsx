"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isCurrent, railIcon, type RailItem } from "@/components/app-rail";

/**
 * The portal's module tabs: one row of links under the portal's top bar, every tab in view (no
 * More menu). On a narrow window the row scrolls sideways.
 */
export function PortalNav({ items }: { items: RailItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Modules" className="flex items-center gap-1.5 px-3 pb-3 md:px-6">
      <div className="sd-scroll flex min-w-0 items-center gap-1.5 overflow-x-auto py-1">
        {items.map((item, i) => {
          const Icon = railIcon(item);
          const on = isCurrent(pathname, item);
          const count = item.count ?? 0;
          return (
            <Link
              key={`${i}-${item.href}`}
              href={item.href}
              aria-current={on ? "page" : undefined}
              // relative: the screen-reader count (sr-only, absolutely placed) stays inside the
              // scrolling row instead of widening the page on a phone.
              className={`relative flex h-10 shrink-0 items-center gap-2 rounded-[0.75rem] px-3.5 text-[0.875rem] font-semibold ${on ? "bg-sd-title text-sd-canvas" : "bg-white text-sd-text shadow-card hover:text-indigo-700"}`}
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
    </nav>
  );
}
