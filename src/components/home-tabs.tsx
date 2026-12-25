"use client";

// The Home module's tabs across the top of My work, the scheduler, tasks, reminders and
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
  { key: "work", label: "My work", href: "/" },
  { key: "scheduler", label: "Scheduler", href: "/scheduler" },
  { key: "team", label: "Tech Availability Chart", href: "/scheduler?tab=team" },
  { key: "tasks", label: "Tasks", href: "/activities" },
  { key: "reminders", label: "Reminders", href: "/reminders" },
  { key: "announcements", label: "Announcements", href: "/announcements" },
];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** The current tab from the path alone; on /scheduler the ?tab= decides between two tabs. */
function currentTab(pathname: string, tab: string | null) {
  if (pathname === "/") return "work";
  if (under(pathname, "/scheduler")) return tab === "team" ? "team" : "scheduler";
  if (under(pathname, "/activities") || under(pathname, "/tasks")) return "tasks";
  if (under(pathname, "/reminders")) return "reminders";
  if (under(pathname, "/announcements")) return "announcements";
  return null;
}

function Tabs({ current, padded }: { current: string | null; padded: boolean }) {
  // Tabs on a line, the current one underlined (as a record's); inside a list sheet they get the
  // sheet's padding, on their own they sit flush. The line is each tab's own, so it scrolls with them.
  return (
    <div className={cx("border-b", padded ? "border-sd-border px-4 pt-2 md:px-6" : "border-sd-input")}>
      <nav aria-label="Home sections" className="sd-scroll flex max-w-full gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === current ? "page" : undefined}
            className={cx(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-[0.8125rem]",
              t.key === current ? "border-indigo-600 font-semibold text-indigo-700" : "border-transparent font-medium text-sd-muted hover:border-sd-input hover:text-sd-title",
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

/** My work, Scheduler, Tech Availability Chart, Tasks, Reminders and Announcements. */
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
