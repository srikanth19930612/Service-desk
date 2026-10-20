import Link from "next/link";
import type { ReactNode } from "react";
import { ListScreen, ModuleIcon, RecordCell, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalProfile, portalStatus, portalVisibleWhere, visibleTemplates } from "@/lib/portal";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { searchSolutions, solutionRef } from "@/lib/solutions/service";
import { formatDateTime } from "@/lib/time";
import { recordNumber } from "@/lib/record-number";

type Area = "requests" | "solutions" | "templates" | "announcements";

/** The views of the "Search in" drop-down, in their order. */
const AREAS: Area[] = ["requests", "solutions", "templates", "announcements"];
const AREA_LABEL: Record<"all" | Area, string> = {
  all: "All",
  requests: "Requests",
  solutions: "Solutions",
  templates: "Request templates",
  announcements: "Announcements",
};

/** Portal search across the requester's requests, announcements, the knowledge base and the service catalog. */
export default async function PortalSearch({ searchParams }: PageProps<"/portal/search">) {
  const user = await requireUser();
  const sp = await searchParams;
  const q = String(sp.q ?? "").trim();
  const [kb, portal, profile, settings] = await Promise.all([getSetting("solutions"), getSetting("portal"), loadPortalProfile(user.id), getSetting("requests")]);
  const look = new Set(portal.searchModules);
  // The areas the administrator left on; solutions also need the knowledge base open to the portal.
  const enabled = AREAS.filter((a) => look.has(a) && (a !== "solutions" || kb.portalSearch));
  const asked = Array.isArray(sp.in) ? sp.in[0] : sp.in;
  const inParam: "all" | Area = enabled.find((a) => a === asked) ?? "all";
  const shows = (a: Area) => Boolean(q) && enabled.includes(a) && (inParam === "all" || inParam === a);
  const hrefFor = (key: "all" | Area) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (key !== "all") params.set("in", key);
    const query = params.toString();
    return query ? `/portal/search?${query}` : "/portal/search";
  };

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const [requests, announcements, articles, services] = await Promise.all([
    shows("requests") ? requestHits(user.id, q) : null,
    shows("announcements") ? announcementHits(q) : null,
    shows("solutions") ? searchSolutions({ q, publicOnly: true, limit: 8, viewerGroupIds: profile.userGroupIds }).then((r) => r.hits) : null,
    shows("templates")
      ? visibleTemplates(profile).then((templates) =>
          templates.filter((t) => {
            const text = `${t.name} ${t.description ?? ""} ${t.serviceCategory?.name ?? ""}`.toLowerCase();
            return words.some((w) => text.includes(w));
          }),
        )
      : null,
  ]);

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={q ? `Results for “${q}”` : "Search"}
          label="Search in"
          current={inParam}
          views={(["all", ...enabled] as const).map((key) => ({ key, label: AREA_LABEL[key], href: hrefFor(key) }))}
        />
      }
      filter={<ToolbarSearch label="Search the help center" value={q} keep={{ in: inParam === "all" ? "" : inParam }} />}
    >
      {!q ? (
        <p className="px-4 py-6 text-[0.8667rem] text-sd-muted md:px-6">Type what you are looking for.</p>
      ) : !enabled.length ? (
        <p className="px-4 py-6 text-[0.8667rem] text-sd-muted md:px-6">No matches.</p>
      ) : (
        <>
          {requests ? (
            <Section label="Requests" count={requests.length}>
              {requests.map((r) => (
                <li key={r.number} className="border-b border-sd-border px-4 py-3 md:px-6">
                  <RecordCell
                    icon={<ModuleIcon module={r.kind === "INCIDENT" ? "incident" : "service"} />}
                    reference={formatRef(r, settings)}
                    title={r.subject}
                    href={`/portal/requests/${r.number}`}
                    meta={[{ label: "Status", value: portalStatus(r.status) }]}
                  />
                </li>
              ))}
            </Section>
          ) : null}
          {announcements ? (
            <Section label="Announcements" count={announcements.length}>
              {announcements.map((a) => (
                <li key={a.id} className="border-b border-sd-border px-4 py-3 md:px-6">
                  <RecordCell
                    icon={<ModuleIcon module="announcement" />}
                    reference=""
                    title={a.title}
                    href={`/portal/announcements/${a.id}`}
                    meta={[{ label: "Starts", value: formatDateTime(a.startsAt) }]}
                  />
                  <p className="mt-1 line-clamp-2 text-[0.8rem] text-sd-muted">{a.body}</p>
                </li>
              ))}
            </Section>
          ) : null}
          {articles ? (
            <Section label="Solutions" count={articles.length}>
              {articles.map((a) => (
                <li key={a.id} className="border-b border-sd-border px-4 py-3 md:px-6">
                  <RecordCell icon={<ModuleIcon module="solution" />} reference={solutionRef(a.number)} title={a.title} href={`/portal/solutions/${a.number}`} />
                  {a.snippet ? <p className="mt-1 line-clamp-2 text-[0.8rem] text-sd-muted">{a.snippet}</p> : null}
                </li>
              ))}
            </Section>
          ) : null}
          {services ? (
            <Section
              label="Request templates"
              count={services.length}
              empty={
                <>
                  No matches.{" "}
                  <Link href="/portal/catalog" className="text-indigo-700 hover:underline">
                    Browse the catalog
                  </Link>
                  .
                </>
              }
            >
              {services.map((t) => (
                <li key={t.id} className="border-b border-sd-border px-4 py-3 md:px-6">
                  <RecordCell
                    icon={<ModuleIcon module={t.kind === "INCIDENT" ? "incident" : "service"} />}
                    reference=""
                    title={t.name}
                    href={`/portal/new/${t.id}`}
                    meta={t.serviceCategory ? [{ label: "Category", value: t.serviceCategory.name }] : undefined}
                  />
                  {t.description ? <p className="mt-1 line-clamp-2 text-[0.8rem] text-sd-muted">{t.description}</p> : null}
                </li>
              ))}
            </Section>
          ) : null}
        </>
      )}
    </ListScreen>
  );
}

/** One area's results under a grey band with its count; an empty area says so in one line. */
function Section({ label, count, empty = "No matches.", children }: { label: string; count: number; empty?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2 className="flex h-[2.4rem] items-center bg-sd-panel px-4 text-[0.8rem] font-semibold text-sd-label md:px-6">
        {label} ({count})
      </h2>
      {count ? <ul>{children}</ul> : <p className="border-b border-sd-border px-4 py-3 text-[0.8667rem] text-sd-muted md:px-6">{empty}</p>}
    </section>
  );
}

/** The requests the person may read whose subject or number matches. */
async function requestHits(userId: string, q: string) {
  const n = recordNumber(q);
  return db.request.findMany({
    where: { AND: [await portalVisibleWhere(userId), { OR: [{ subject: { contains: q, mode: "insensitive" } }, ...(n ? [{ number: n }] : [])] }] },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { number: true, subject: true, kind: true, status: { select: { name: true, systemKey: true, statusType: true, stopTimer: true, color: true } } },
  });
}

/** Live announcements shown to requesters whose title or text matches. */
async function announcementHits(q: string) {
  const now = new Date();
  return db.announcement.findMany({
    where: { showToRequesters: true, startsAt: { lte: now }, AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, { OR: [{ title: { contains: q, mode: "insensitive" } }, { body: { contains: q, mode: "insensitive" } }] }] },
    orderBy: { startsAt: "desc" },
    take: 5,
    select: { id: true, title: true, body: true, startsAt: true },
  });
}
