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
export const homeTabsBleed = "mb-5 block";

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

function Tabs({ current, padded }: { current: string | null; padded: boolean }) {
  // A pill switcher; inside a list sheet it gets the sheet's padding, on its own it sits flush.
  return (
    <div className={padded ? "px-4 pt-4 md:px-6" : undefined}>
      <nav aria-label="Home sections" className="sd-scroll inline-flex max-w-full gap-1 overflow-x-auto rounded-[0.875rem] bg-white p-1 shadow-card">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === current ? "page" : undefined}
            className={cx(
              "whitespace-nowrap rounded-[0.625rem] px-3.5 py-2 text-[0.8125rem] font-semibold",
              t.key === current ? "bg-indigo-600 text-white shadow-[0_6px_14px_-6px_var(--color-indigo-500)]" : "text-sd-muted hover:bg-indigo-50 hover:text-indigo-700",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function TabsWithQuery({ pathname, padded }: { pathname: string; padded: boolean }) {
  const tab = useSearchParams().get("tab");
  return <Tabs current={currentTab(pathname, tab)} padded={padded} />;
}

/** Dashboard, Scheduler, Tech Availability Chart, Tasks, Reminders and Announcements. */
export function HomeTabs({ bleed = false }: { bleed?: boolean }) {
  const pathname = usePathname();
  // Only the scheduler's two tabs need the query; until it is known the path decides.
  const tabs = (
    <Suspense fallback={<Tabs current={currentTab(pathname, null)} padded={!bleed} />}>
      <TabsWithQuery pathname={pathname} padded={!bleed} />
    </Suspense>
  );
  return bleed ? <div className={homeTabsBleed}>{tabs}</div> : tabs;
}
