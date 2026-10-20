import { Lightbulb, Search, ShoppingCart, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { incidentTemplate, loadPortalProfile, ownTabWhere, SUMMARY_FILTERS, visibleTemplates, type SummaryFilter } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { HeroArt } from "./hero-art";
import { AnnouncementsWidget, AssetsWidget, SummaryWidget } from "./home-widgets";

const SUMMARY_KEYS = Object.keys(SUMMARY_FILTERS) as SummaryFilter[];

/** "a", "a or b", "a, b or c". */
function orList(items: string[]) {
  return items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

/**
 * The My summary widget's numbers: the requester's own requests per summary filter (the same
 * filters as the requests list), and what waits on them when they approve, or ever have.
 */
async function loadSummary(userId: string) {
  const ids = await approverIdsFor(db, userId);
  const [counts, waiting, approvals, votes] = await Promise.all([
    Promise.all(SUMMARY_KEYS.map(async (k) => [k, await db.request.count({ where: ownTabWhere(userId, SUMMARY_FILTERS[k].tab, k) })] as const)),
    pendingApprovalCount(userId),
    db.approval.count({ where: { approverId: { in: ids } } }),
    db.cabVote.count({ where: { approverId: { in: ids } } }),
  ]);
  return { counts: Object.fromEntries(counts) as Record<SummaryFilter, number>, waiting: approvals + votes > 0 ? waiting : null };
}

type Tile = { href: string; Icon: LucideIcon; question: string; label: string; background: string };

export default async function PortalHome() {
  const user = await requireUser();
  const profile = await loadPortalProfile(user.id);
  const now = new Date();
  const [portal, kb, templates] = await Promise.all([getSetting("portal"), getSetting("solutions"), visibleTemplates(profile)]);
  const tabs = new Set(portal.navTabs);
  const incident = incidentTemplate(templates);
  const [summary, announcements, assets] = await Promise.all([
    tabs.has("requests") ? loadSummary(user.id) : null,
    tabs.has("announcements")
      ? db.announcement.findMany({
          where: { showToRequesters: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          orderBy: { startsAt: "desc" },
          take: 10,
          select: { id: true, title: true, startsAt: true },
        })
      : null,
    tabs.has("assets")
      ? db.asset.findMany({
          where: { userId: user.id, isDeleted: false },
          orderBy: { name: "asc" },
          take: 20,
          select: { id: true, name: true, tag: true, serialNumber: true, product: { select: { name: true, productType: { select: { name: true } } } } },
        })
      : null,
  ]);

  // What the hero search looks in, in the order portal search shows them.
  const searchIn = [
    portal.searchModules.includes("announcements") ? "announcements" : null,
    kb.portalSearch && portal.searchModules.includes("solutions") ? "solutions" : null,
    portal.searchModules.includes("templates") ? "request templates" : null,
    portal.searchModules.includes("requests") ? "requests" : null,
  ].filter((m): m is string => m !== null);

  // Fixed colours, not the accent: every stop keeps white text at 4.5:1 or better, and hover
  // only darkens them.
  const tiles: Tile[] = [
    ...(incident
      ? [{ href: `/portal/new/${incident.id}`, Icon: TriangleAlert, question: "Something not working?", label: "Report an issue", background: "bg-linear-to-r from-[#e01a4f] to-[#d42a5f]" }]
      : []),
    ...(tabs.has("catalog") ? [{ href: "/portal/catalog", Icon: ShoppingCart, question: "Need something new?", label: "Service request", background: "bg-[#0b7f63]" }] : []),
    ...(kb.portalSearch && tabs.has("solutions")
      ? [{ href: "/portal/solutions", Icon: Lightbulb, question: "Need quick answers?", label: "Knowledge base", background: "bg-linear-to-r from-[#2f6fed] to-[#5b4fdb]" }]
      : []),
  ];
  const first = user.name.split(" ")[0];

  return (
    <>
      <section className="-mx-4 -mt-4 grid items-center gap-8 bg-linear-to-br from-sd-hero-from to-sd-hero-to px-4 pb-[1.6667rem] pt-[2rem] shadow-[inset_0_0_0.2rem_rgba(0,0,0,0.13)] md:-mx-6 md:-mt-6 md:px-8 lg:min-h-[39.4667rem] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:pt-[4rem]">
        <HeroArt className="hidden lg:block" />
        <div className="min-w-0">
          <h1 className="text-sd-title">
            <span className="block text-[1.6rem] font-normal leading-tight">
              Hello, {first} <span aria-hidden>{"\u{1F44B}"}</span>
            </span>
            <span className="block pb-[1.6rem] pt-[1rem] text-[2.1333rem] font-black leading-tight">{portal.welcomeText}</span>
          </h1>
          {searchIn.length ? (
            <form action="/portal/search" method="get" role="search" aria-label="Portal search" className="max-w-[32.0667rem] rounded-[0.5333rem] bg-sd-hero-frame p-[0.4rem]">
              <div className="relative">
                <label htmlFor="hero-search" className="sr-only">
                  Search the help center
                </label>
                <input
                  id="hero-search"
                  name="q"
                  type="search"
                  maxLength={200}
                  placeholder={`Search ${orList(searchIn)}`}
                  className="h-[2.2667rem] w-full rounded-[0.3333rem] border border-sd-border bg-white pl-3 pr-10 text-[0.8667rem] text-sd-text placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Search"
                  className="absolute right-1 top-1/2 flex h-[1.8667rem] w-[1.8667rem] -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                >
                  <Search className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </form>
          ) : null}
          {tiles.length ? (
            <div className="mt-[3.3333rem] grid max-w-[48.3333rem] gap-4 sm:grid-cols-3">
              {tiles.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  className={`flex min-h-[6.2rem] min-w-0 items-center gap-3 rounded-lg px-[1.2rem] py-[1.6rem] text-white shadow-[0_0.2667rem_1rem_var(--color-sd-tile-shadow)] hover:brightness-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sd-title ${t.background}`}
                >
                  <t.Icon className="h-[2.1333rem] w-[2.1333rem] shrink-0" strokeWidth={1.5} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[0.8rem]">{t.question}</span>
                    <span className="block text-[1.2rem] font-semibold leading-tight">{t.label}</span>
                  </span>
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {summary || announcements || assets ? (
        <div className="mt-4 grid gap-3.5 lg:grid-cols-3">
          {summary ? <SummaryWidget counts={summary.counts} waiting={summary.waiting} /> : null}
          {announcements ? <AnnouncementsWidget items={announcements} /> : null}
          {assets ? <AssetsWidget assets={assets} incidentId={incident?.id ?? null} /> : null}
        </div>
      ) : null}
    </>
  );
}
