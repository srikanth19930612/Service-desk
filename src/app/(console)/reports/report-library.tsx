"use client";

// Phase 436: the ready-made reports, by folder, narrowed down as the person types. Every word typed
// must be in the report's name, its description or its folder.
import { AppWindow, Boxes, ChartColumn, ClipboardList, Clock, FileText, Hourglass, Search, ShoppingCart, Smile, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyNote } from "@/components/ui";
import { matchReports, type ReportGroup } from "./report-match";

export type { ReportGroup } from "./report-match";

const ICONS: [RegExp, LucideIcon][] = [
  [/time spent|timespent/i, Hourglass],
  [/purchas|contract|cost/i, ShoppingCart],
  [/software/i, AppWindow],
  [/asset|cmdb/i, Boxes],
  [/survey|satisf/i, Smile],
  [/time|worklog/i, Clock],
  [/technician|user|people|requester/i, Users],
  [/problem|change|release|project|task/i, ClipboardList],
  [/solution|knowledge|audit/i, FileText],
];
const iconOf = (name: string) => ICONS.find(([re]) => re.test(name))?.[1] ?? ChartColumn;

export function ReportLibrary({ groups }: { groups: ReportGroup[] }) {
  const [q, setQ] = useState("");
  const shown = matchReports(groups, q);
  const count = (gs: ReportGroup[]) => gs.reduce((a, g) => a + g.items.length, 0);
  const found = count(shown);
  return (
    <section aria-label="Report library" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[1rem] font-semibold text-sd-title">
          Report library <span className="text-[0.8125rem] font-normal text-sd-muted">· {count(groups)} ready-made reports</span>
        </h2>
        <div className="relative w-full sm:w-80">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sd-muted" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Find a report"
            placeholder="Find a report"
            className="h-9 w-full rounded-md border border-sd-input bg-white pl-9 pr-3 text-[0.8667rem] text-sd-title placeholder:text-sd-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>
      <p role="status" className="sr-only">
        {q.trim() ? `${found} ${found === 1 ? "report" : "reports"} found` : ""}
      </p>
      {shown.length ? (
        <div className="gap-4 lg:columns-2">
          {shown.map((g) => {
            const Icon = iconOf(g.name);
            return (
              <div key={g.name} className="mb-4 break-inside-avoid overflow-hidden rounded-lg border border-sd-border bg-white">
                <h3 className="flex items-center gap-2.5 border-b border-sd-border bg-sd-canvas px-4 py-2.5 text-[0.8667rem] font-semibold text-sd-title">
                  <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-50 text-indigo-700">
                    <Icon className="h-4 w-4" />
                  </span>
                  {g.name}
                  <span aria-hidden className="ml-auto rounded-full bg-white px-2 py-0.5 text-[0.75rem] font-medium tabular-nums text-sd-muted">
                    {g.items.length}
                  </span>
                </h3>
                <ul className="py-1">
                  {g.items.map((r) => (
                    // The whole row is the link's target; the description stays out of its name.
                    <li key={r.href} className="relative px-4 py-2 transition-colors hover:bg-indigo-50/60">
                      <Link href={r.href} className="text-[0.8667rem] font-medium text-sd-title after:absolute after:inset-0 hover:text-indigo-700">
                        {r.name}
                      </Link>
                      <p className="text-[0.8rem] leading-snug text-sd-muted">{r.about}</p>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-10 text-center text-[0.8667rem] text-sd-muted">
          <EmptyNote>No report matches “{q.trim()}”.</EmptyNote>
        </div>
      )}
    </section>
  );
}
