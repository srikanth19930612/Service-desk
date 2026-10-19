"use client";

import { Database, FileText, Globe, LayoutDashboard, Monitor, Repeat, Search, SlidersHorizontal, Ticket, Users, type LucideProps } from "lucide-react";
import Link from "next/link";
import { Fragment, useState, type ComponentType, type ReactNode } from "react";
import { searchSetup, type SetupGroup } from "./nav";

export type AdminGroup = SetupGroup;

const ICONS: Record<string, ComponentType<LucideProps>> = {
  Organization: Globe,
  "Users & permissions": Users,
  Helpdesk: Ticket,
  "Problems, changes & releases": Repeat,
  "Assets & CMDB": Monitor,
  Templates: FileText,
  "Self-service portal": LayoutDashboard,
  Automation: SlidersHorizontal,
  Data: Database,
};

/** A heading id from a group title: "Users & permissions" -> "setup-users-permissions" (no spaces, so aria-labelledby resolves). */
const headingId = (title: string) => `setup-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;

/**
 * The Setup home, as the reference lays it out: a search line in the middle and every
 * settings page grouped under a line icon, the pages run together with "|" between them.
 */
export function AdminHome({ groups, action }: { groups: AdminGroup[]; action?: ReactNode }) {
  const [q, setQ] = useState("");
  const shown = searchSetup(groups, q);
  return (
    <div>
      <div className="mb-8 grid items-center gap-3 md:grid-cols-[1fr_minmax(0,28rem)_1fr]">
        <div className="relative md:col-start-2">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search in Setup"
            aria-label="Search in Setup"
            className="h-9 w-full border-0 border-b border-sd-input bg-transparent pl-1 pr-8 text-[0.8667rem] text-sd-text placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <Search className="pointer-events-none absolute right-1 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
        </div>
        {action ? <div className="flex justify-end">{action}</div> : null}
      </div>
      {shown.length === 0 ? <p className="text-center text-[0.8667rem] text-sd-muted">Nothing in Setup matches &ldquo;{q}&rdquo;.</p> : null}
      <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((g) => {
          const Icon = ICONS[g.title] ?? SlidersHorizontal;
          return (
            <section key={g.title} aria-labelledby={headingId(g.title)} className="min-w-0">
              <Icon className="mb-2 h-10 w-10 text-indigo-600" strokeWidth={1.25} aria-hidden />
              <h2 id={headingId(g.title)} className="mb-1.5 text-[1rem] font-normal text-indigo-600">
                {g.title}
              </h2>
              <p className="text-[0.8667rem] leading-6 text-sd-text">
                {g.links.map((l, i) => (
                  <Fragment key={l.href}>
                    {/* A page name and its "|" never break across lines; the line breaks after the "|", as in the reference. */}
                    <span className="whitespace-nowrap">
                      <Link href={l.href} title={l.short ? l.label : undefined} className="hover:text-indigo-700 hover:underline">
                        {l.short ?? l.label}
                      </Link>
                      {i < g.links.length - 1 ? <span className="text-slate-300" aria-hidden> |</span> : null}
                    </span>{" "}
                  </Fragment>
                ))}
              </p>
            </section>
          );
        })}
      </div>
    </div>
  );
}
