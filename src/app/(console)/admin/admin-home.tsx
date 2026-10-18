"use client";

import { Database, FileText, Globe, LayoutDashboard, Monitor, Repeat, Search, SlidersHorizontal, Ticket, Users, type LucideProps } from "lucide-react";
import Link from "next/link";
import { useState, type ComponentType } from "react";

export type AdminGroup = { title: string; links: { href: string; label: string }[] };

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

/** The Setup home: a search box and every settings page grouped, as the reference lays it out. */
export function AdminHome({ groups }: { groups: AdminGroup[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle
    ? groups.map((g) => ({ ...g, links: g.links.filter((l) => l.label.toLowerCase().includes(needle) || g.title.toLowerCase().includes(needle)) })).filter((g) => g.links.length)
    : groups;
  return (
    <div>
      <div className="relative mb-6 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search in Setup"
          aria-label="Search in Setup"
          className="h-9 w-full rounded border border-sd-input bg-white pl-9 pr-3 text-[13px] focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
        />
      </div>
      {shown.length === 0 ? <p className="text-[13px] text-sd-muted">Nothing in Setup matches &ldquo;{q}&rdquo;.</p> : null}
      <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {shown.map((g) => {
          const Icon = ICONS[g.title] ?? SlidersHorizontal;
          return (
            <section key={g.title} aria-labelledby={`setup-${g.title}`} className="min-w-0 break-words">
              <div className="mb-2 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                </span>
                <h2 id={`setup-${g.title}`} className="text-[14px] font-semibold text-sd-title">
                  {g.title}
                </h2>
              </div>
              <p className="text-[13px] leading-6 text-slate-700">
                {g.links.map((l, i) => (
                  <span key={l.href}>
                    {i ? <span className="mx-1.5 text-slate-300">|</span> : null}
                    <Link href={l.href} className="hover:text-indigo-700 hover:underline">
                      {l.label}
                    </Link>
                  </span>
                ))}
              </p>
            </section>
          );
        })}
      </div>
    </div>
  );
}
