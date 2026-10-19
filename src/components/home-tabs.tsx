"use client";

// The Home module's tabs across the top of the dashboard, scheduler, tasks, reminders and
// announcements pages.
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { cx } from "./ui";

/**
 * Pulls the tabs to the edges of the padded content area, for pages that are not on
 * ListScreen (ListScreen pages pass <HomeTabs /> through `above`). Client code only: a
 * string exported from a "use client" file does not reach server components as a string,
 * so server pages use <HomeTabs bleed /> instead.
 */
export const homeTabsBleed = "-mx-4 -mt-4 mb-4 block md:-mx-6 md:-mt-6";

type Tab = { key: string; label: string; href: string };

const TABS: Tab[] = [
  { key: "dashboard", label: "Dashboard", href: "/" },
  { key: "scheduler", label: "Scheduler", href: "/scheduler" },
  { key: "team", label: "Tech Availability Chart", href: "/scheduler?tab=team" },
  { key: "tasks", label: "Tasks", href: "/activities" },
  { key: "reminders", label: "Reminders", href: "/reminders" },
  { key: "announcements", label: "Announcements", href: "/announcements" },
];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** The current tab from the path alone; on /scheduler the ?tab= decides between two tabs. */
function currentTab(pathname: string, tab: string | null) {
  if (pathname === "/") return "dashboard";
  if (under(pathname, "/scheduler")) return tab === "team" ? "team" : "scheduler";
  if (under(pathname, "/activities") || under(pathname, "/tasks")) return "tasks";
  if (under(pathname, "/reminders")) return "reminders";
  if (under(pathname, "/announcements")) return "announcements";
  return null;
}

function Tabs({ current }: { current: string | null }) {
  // The grey line sits on a wrapper and the scrolling nav overlaps it by 1px, so the blue
  // underline covers the line without the nav overflowing (which would add a scrollbar).
  return (
    <div className="border-b border-sd-border bg-white">
      <nav aria-label="Home sections" className="-mb-px flex gap-6 overflow-x-auto px-4 md:px-6">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === current ? "page" : undefined}
            className={cx(
              "whitespace-nowrap border-b-2 py-2.5 text-[1rem] font-normal",
              t.key === current ? "border-indigo-600 text-indigo-600" : "border-transparent text-sd-text hover:text-sd-title",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function TabsWithQuery({ pathname }: { pathname: string }) {
  const tab = useSearchParams().get("tab");
  return <Tabs current={currentTab(pathname, tab)} />;
}

/** Dashboard, Scheduler, Tech Availability Chart, Tasks, Reminders and Announcements. */
export function HomeTabs({ bleed = false }: { bleed?: boolean }) {
  const pathname = usePathname();
  // Only the scheduler's two tabs need the query; until it is known the path decides.
  const tabs = (
    <Suspense fallback={<Tabs current={currentTab(pathname, null)} />}>
      <TabsWithQuery pathname={pathname} />
    </Suspense>
  );
  return bleed ? <div className={homeTabsBleed}>{tabs}</div> : tabs;
}
