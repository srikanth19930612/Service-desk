import { listPortalAnnouncements } from "@/lib/announcements";
import { Laptop, Lightbulb, Search, ShoppingCart, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { pendingApprovalCount } from "@/lib/my-approvals";
import { frequentTemplates, incidentTemplate, loadPortalProfile, ownTabWhere, SUMMARY_FILTERS, visibleTemplates, type SummaryFilter } from "@/lib/portal";
import { auditsWaiting, homeConsumables, myAuditQuestions } from "@/lib/portal-assets";
import { homeLayoutFor, previewLayout, shownWidgets, widgetGridClass, type PortalWidget } from "@/lib/portal-pages";
import { formatRef } from "@/lib/requests/ref";
import { pendingSurveysFor } from "@/lib/requests/survey";
import { getSetting } from "@/lib/settings";
import { searchSolutions, solutionRef } from "@/lib/solutions/service";
import { AnnouncementsWidget, AssetsWidget, ConsumablesWidget, FrequentTemplatesWidget, PendingSurveysWidget, PopularSolutionsWidget, SummaryWidget } from "./home-widgets";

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

export default async function PortalHome({ searchParams }: PageProps<"/portal">) {
  const user = await requireUser();
  const profile = await loadPortalProfile(user.id);
  const [portal, kb, survey, prefixes, templates] = await Promise.all([
    getSetting("portal"),
    getSetting("solutions"),
    getSetting("survey"),
    getSetting("requests"),
    visibleTemplates(profile),
  ]);
  const tabs = new Set(portal.navTabs);
  const incident = incidentTemplate(templates);
  const kbTab = kb.portalSearch && tabs.has("solutions");
  // Phase 344: the home page set up for this person's user groups (Setup › Portal home pages), or the
  // standard one. An admin who may manage the portal previews any page with ?page=<id>.
  const sp = await searchParams;
  const previewId = typeof sp.page === "string" && can(user, "admin.portal", "manage") ? sp.page : null;
  const preview = previewId ? await previewLayout(previewId) : null;
  const layout = preview ?? (await homeLayoutFor(profile.userGroupIds));
  // A layout only picks and orders: each widget still needs what the portal itself requires.
  // Phase 352: My pending surveys follows the satisfaction survey's own switch, as Popular solutions
  // follows the knowledge base's.
  // Phase 353: Consumables given to me is a view of the Assets tab, open to everyone who has the
  // tab, so the widget goes with the tab, as My assets does.
  // Phase 354: Frequently used templates is a shortcut into the Catalog, so it goes with the Catalog
  // tab, as the Service request shortcut card does.
  const show = new Set(
    shownWidgets(layout, {
      summary: tabs.has("requests"),
      announcements: tabs.has("announcements"),
      popular: kbTab,
      assets: tabs.has("assets"),
      surveys: survey.enabled,
      consumables: tabs.has("assets"),
      frequent: tabs.has("catalog"),
    }),
  );
  const [summary, announcements, assets, popular, surveys, consumables, frequent, auditWaiting] = await Promise.all([
    show.has("summary") ? loadSummary(user.id) : null,
    show.has("announcements")
      ? listPortalAnnouncements(user, { take: 10 })
      : null,
    show.has("assets")
      ? db.asset.findMany({
          where: { userId: user.id, isDeleted: false },
          orderBy: { name: "asc" },
          take: 20,
          select: { id: true, name: true, tag: true, serialNumber: true, product: { select: { name: true, productType: { select: { name: true } } } } },
        })
      : null,
    // Phase 339: the five most read articles the person may open, while the knowledge base is on.
    show.has("popular") ? searchSolutions({ publicOnly: true, viewerGroupIds: profile.userGroupIds, order: "popular", limit: 5 }).then((r) => r.hits) : null,
    // Phase 352: the person's own surveys still open, newest first.
    show.has("surveys") ? pendingSurveysFor(user.id) : null,
    // Phase 353: the signed-in person's own consumables, as the Assets tab lists them.
    show.has("consumables") ? homeConsumables(user.id) : null,
    // Phase 354: the templates the person raises most, out of those the Catalog offers them now
    // (`templates` is the Catalog's own list).
    show.has("frequent") ? frequentTemplates(user.id, templates) : null,
    // Phase 363: how many of the person's assets an open audit is asking them about (My assets' one extra line).
    show.has("assets") ? myAuditQuestions(user.id).then(auditsWaiting) : 0,
  ]);
  const widgets = layout.widgets.filter((w) => show.has(w));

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

  const widgetNodes: Record<PortalWidget, ReactNode> = {
    summary: summary ? <SummaryWidget key="summary" counts={summary.counts} waiting={summary.waiting} /> : null,
    announcements: announcements ? <AnnouncementsWidget key="announcements" items={announcements.map((a) => ({ id: a.id, title: a.title, startsAt: a.startsAt, following: a.followers.length > 0 }))} /> : null,
    popular: popular ? (
      <PopularSolutionsWidget key="popular" items={popular.map((s) => ({ number: s.number, title: s.title, reference: solutionRef(s.number, kb.prefix), views: s.views }))} />
    ) : null,
    assets: assets ? <AssetsWidget key="assets" assets={assets} incidentId={incident?.id ?? null} auditWaiting={auditWaiting} /> : null,
    surveys: surveys ? (
      <PendingSurveysWidget
        key="surveys"
        items={surveys.map((s) => ({ id: s.id, reference: formatRef(s.request, prefixes), subject: s.request.subject, sentAt: s.sentAt }))}
      />
    ) : null,
    consumables: consumables ? (
      <ConsumablesWidget
        key="consumables"
        total={consumables.total}
        items={consumables.items.map((c) => ({ ...c, request: c.request ? { number: c.request.number, reference: formatRef(c.request, prefixes) } : null }))}
      />
    ) : null,
    frequent: frequent ? (
      <FrequentTemplatesWidget key="frequent" items={frequent.map((f) => ({ id: f.template.id, name: f.template.name, kind: f.template.kind, count: f.count, lastUsedAt: f.lastUsedAt }))} />
    ) : null,
  };

  return (
    <>
      {preview ? (
        <p role="status" className="mb-4 rounded-[0.75rem] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[0.8125rem] font-medium text-amber-900">
          Preview of the home page “{preview.page!.name}”. Requesters see it only when it is switched on and shared with them. Widgets follow
          your own access, so theirs may differ.
        </p>
      ) : null}
      {layout.showBanner ? (
      /* The welcome card: a violet-to-coral gradient with the greeting and the big search. */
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
      ) : (
        <h1 className="sr-only">Hello, {first}!</h1>
      )}
      {layout.showTiles && tiles.length ? (
        <div className={`${layout.showBanner ? "mt-5 " : ""}grid gap-4 sm:grid-cols-2 xl:grid-cols-4`}>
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

      {widgets.length ? (
        <div data-home-page={layout.page?.name} className={`${layout.showBanner || (layout.showTiles && tiles.length) ? "mt-5 " : ""}grid gap-4 ${widgetGridClass(layout.columns, widgets.length)}`}>
          {widgets.map((w) => widgetNodes[w])}
        </div>
      ) : null}
    </>
  );
}
