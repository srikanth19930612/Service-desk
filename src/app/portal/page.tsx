import { listPortalAnnouncements } from "@/lib/announcements";
import { Laptop, Lightbulb, Search, ShoppingCart, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { incidentTemplate, loadPortalProfile, ownTabWhere, SUMMARY_FILTERS, visibleTemplates, type SummaryFilter } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { searchSolutions, solutionRef } from "@/lib/solutions/service";
import { AnnouncementsWidget, AssetsWidget, PopularSolutionsWidget, SummaryWidget } from "./home-widgets";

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
    // Phase 261: approvals delegated to them ad hoc count too.
    db.approval.count({ where: { OR: [{ approverId: { in: ids } }, { delegatedToId: userId }] } }),
    db.cabVote.count({ where: { approverId: { in: ids } } }),
  ]);
  return { counts: Object.fromEntries(counts) as Record<SummaryFilter, number>, waiting: approvals + votes > 0 ? waiting : null };
}

type Tile = { href: string; Icon: LucideIcon; question: string; label: string; tone: string };

export default async function PortalHome() {
  const user = await requireUser();
  const profile = await loadPortalProfile(user.id);
  const [portal, kb, templates] = await Promise.all([getSetting("portal"), getSetting("solutions"), visibleTemplates(profile)]);
  const tabs = new Set(portal.navTabs);
  const incident = incidentTemplate(templates);
  const kbTab = kb.portalSearch && tabs.has("solutions");
  const [summary, announcements, assets, popular] = await Promise.all([
    tabs.has("requests") ? loadSummary(user.id) : null,
    tabs.has("announcements")
      ? listPortalAnnouncements(user, { take: 10 })
      : null,
    tabs.has("assets")
      ? db.asset.findMany({
          where: { userId: user.id, isDeleted: false },
          orderBy: { name: "asc" },
          take: 20,
          select: { id: true, name: true, tag: true, serialNumber: true, product: { select: { name: true, productType: { select: { name: true } } } } },
        })
      : null,
    // Phase 339: the five most read articles the person may open, while the knowledge base is on.
    kbTab ? searchSolutions({ publicOnly: true, viewerGroupIds: profile.userGroupIds, order: "popular", limit: 5 }).then((r) => r.hits) : null,
  ]);
  const widgets = [summary, announcements, popular, assets].filter((w) => w !== null).length;

  // What the hero search looks in, in the order portal search shows them.
  const searchIn = [
    portal.searchModules.includes("announcements") ? "announcements" : null,
    kb.portalSearch && portal.searchModules.includes("solutions") ? "solutions" : null,
    portal.searchModules.includes("templates") ? "request templates" : null,
    portal.searchModules.includes("requests") ? "requests" : null,
  ].filter((m): m is string => m !== null);

  // Each tile's icon colour: fixed hues, not the accent, so the three read apart in both themes.
  const tiles: Tile[] = [
    ...(incident ? [{ href: `/portal/new/${incident.id}`, Icon: TriangleAlert, question: "Something not working?", label: "Report an issue", tone: "oklch(60% 0.2 25)" }] : []),
    ...(tabs.has("catalog") ? [{ href: "/portal/catalog", Icon: ShoppingCart, question: "Need something new?", label: "Service request", tone: "oklch(58% 0.12 170)" }] : []),
    ...(kbTab
      ? [{ href: "/portal/solutions", Icon: Lightbulb, question: "Need quick answers?", label: "Knowledge base", tone: "oklch(68% 0.16 75)" }]
      : []),
    ...(tabs.has("assets") ? [{ href: "/portal/assets", Icon: Laptop, question: "Your laptop or phone?", label: "My devices", tone: "oklch(60% 0.19 258)" }] : []),
  ];
  const first = user.name.split(" ")[0];

  return (
    <>
      {/* The welcome card: a violet-to-coral gradient with the greeting and the big search. */}
      <section className="relative overflow-hidden rounded-xl bg-linear-120 from-sd-hero-from via-indigo-500 to-sd-hero-to px-6 py-9 text-white shadow-card md:px-11 md:py-12">
        <span aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-white/10" />
        <span aria-hidden className="pointer-events-none absolute -bottom-24 right-40 h-56 w-56 rounded-full bg-white/10" />
        <div className="relative max-w-3xl">
          <h1>
            <span className="block text-[1rem] font-bold text-white/85">Hello, {first}!</span>
            <span className="mt-2 block max-w-[18ch] text-[2rem] font-extrabold leading-[1.08] tracking-[-0.03em] text-balance md:text-[2.625rem]">{portal.welcomeText}</span>
          </h1>
          {searchIn.length ? (
            <form action="/portal/search" method="get" role="search" aria-label="Portal search" className="mt-7 max-w-2xl">
              <div className="relative">
                <label htmlFor="hero-search" className="sr-only">
                  Search the help center
                </label>
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  id="hero-search"
                  name="q"
                  type="search"
                  maxLength={200}
                  placeholder={`Search ${orList(searchIn)}`}
                  className="h-14 w-full rounded-[1rem] border-0 bg-white pl-12 pr-28 text-[1rem] text-sd-title shadow-pop placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-white/40"
                />
                <button
                  type="submit"
                  aria-label="Search"
                  className="absolute right-2 top-1/2 flex h-10 -translate-y-1/2 items-center rounded-[0.75rem] bg-indigo-600 px-4 text-[0.875rem] font-bold text-white hover:bg-indigo-700"
                >
                  <span aria-hidden>Search</span>
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </section>
      {tiles.length ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              className="group flex min-w-0 items-center gap-4 rounded-xl bg-white p-5 shadow-card transition-transform hover:-translate-y-0.5"
            >
              <span
                aria-hidden
                className="flex h-13 w-13 shrink-0 items-center justify-center rounded-[1rem]"
                style={{ backgroundColor: `color-mix(in oklab, ${t.tone} 15%, transparent)`, color: t.tone }}
              >
                <t.Icon className="h-6 w-6" strokeWidth={2.1} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="order-2 block text-[0.8125rem] font-medium text-sd-muted">{t.question}</span>
                <span className="order-1 block text-[1.0625rem] font-extrabold text-sd-title group-hover:text-indigo-700">{t.label}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : null}

      {widgets ? (
        <div className={`mt-5 grid gap-4 ${widgets === 4 ? "md:grid-cols-2 2xl:grid-cols-4" : "lg:grid-cols-3"}`}>
          {summary ? <SummaryWidget counts={summary.counts} waiting={summary.waiting} /> : null}
          {announcements ? <AnnouncementsWidget items={announcements} /> : null}
          {popular ? <PopularSolutionsWidget items={popular.map((s) => ({ number: s.number, title: s.title, reference: solutionRef(s.number, kb.prefix), views: s.views }))} /> : null}
          {assets ? <AssetsWidget assets={assets} incidentId={incident?.id ?? null} /> : null}
        </div>
      ) : null}
    </>
  );
}
