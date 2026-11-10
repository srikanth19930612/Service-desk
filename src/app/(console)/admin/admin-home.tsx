"use client";

import { Database, FileText, Globe, LayoutDashboard, Monitor, Repeat, Search, SlidersHorizontal, Ticket, Users, type LucideProps } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentType, type ReactNode } from "react";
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
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="min-w-0">
          <p className="text-[1.75rem] font-extrabold leading-9 tracking-[-0.025em] text-sd-title" aria-hidden>
            Setup
          </p>
          <p className="text-[0.875rem] text-sd-muted">Everything that shapes how the desk works, in one place.</p>
        </div>
        <div className="relative ml-auto w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search in Setup"
            aria-label="Search in Setup"
            className="h-11 w-full rounded-[0.875rem] border border-transparent bg-white pl-9 pr-3 text-[0.875rem] text-sd-title shadow-card placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-4 focus:ring-indigo-500/15"
          />
        </div>
        {action ? <div className="flex justify-end">{action}</div> : null}
      </div>
      {shown.length === 0 ? <p className="py-10 text-center text-[0.875rem] text-sd-muted">Nothing in Setup matches &ldquo;{q}&rdquo;.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {shown.map((g) => {
          const Icon = ICONS[g.title] ?? SlidersHorizontal;
          return (
            <section key={g.title} aria-labelledby={headingId(g.title)} className="min-w-0 rounded-xl bg-white p-5 shadow-card">
              <div className="mb-3 flex items-center gap-2.5">
                <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.75rem] bg-indigo-50 text-indigo-600">
                  <Icon className="h-[1.125rem] w-[1.125rem]" strokeWidth={1.75} />
                </span>
                <h2 id={headingId(g.title)} className="text-[1rem] font-extrabold text-sd-title">
                  {g.title}
                </h2>
              </div>
              <ul className="grid gap-0.5 text-[0.8125rem]">
                {g.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} title={l.short ? l.label : undefined} className="-mx-2 block truncate rounded-[0.625rem] px-2 py-1.5 font-medium text-sd-text hover:bg-indigo-50 hover:text-indigo-700">
                      {l.short ?? l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
