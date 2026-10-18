import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalProfile, portalVisibleWhere, visibleTemplates } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { searchSolutions } from "@/lib/solutions/service";

/** Portal search across the service catalog and the knowledge base. */
export default async function PortalSearch({ searchParams }: PageProps<"/portal/search">) {
  const user = await requireUser();
  const q = String((await searchParams).q ?? "").trim();
  const [kb, templates, portal] = await Promise.all([getSetting("solutions"), visibleTemplates(await loadPortalProfile(user.id)), getSetting("portal")]);
  const look = new Set(portal.searchModules);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const services = q && look.has("templates")
    ? templates.filter((t) => {
        const text = `${t.name} ${t.description ?? ""} ${t.serviceCategory?.name ?? ""}`.toLowerCase();
        return words.some((w) => text.includes(w));
      })
    : [];
  const articles = q && kb.portalSearch && look.has("solutions") ? (await searchSolutions({ q, publicOnly: true, limit: 8 })).hits : [];

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={q ? `Results for “${q}”` : "Search"} />
      <form className="flex gap-2">
        <input name="q" defaultValue={q} aria-label="Search" className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm" />
        <button className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Search</button>
      </form>
      {look.has("requests") && q ? <MyRequestHits userId={user.id} q={q} /> : null}
      {look.has("announcements") && q ? <AnnouncementHits q={q} /> : null}
      {kb.portalSearch && look.has("solutions") ? (
        <section>
          <h2 className="mb-2 font-semibold">Help articles</h2>
          {articles.length === 0 ? (
            <p className="text-sm text-slate-500">No articles match.</p>
          ) : (
            <ul className="space-y-3">
              {articles.map((a) => (
                <li key={a.id}>
                  <Link href={`/portal/solutions/${a.number}`} className="font-medium text-indigo-700 hover:underline">
                    {a.title}
                  </Link>
                  <p className="line-clamp-2 text-sm text-slate-600">{a.snippet}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {look.has("templates") ? (
      <section>
        <h2 className="mb-2 font-semibold">Services</h2>
        {services.length === 0 ? (
          <p className="text-sm text-slate-500">
            No services match.{" "}
            <Link href="/portal/catalog" className="text-indigo-700 underline">
              Browse the catalog
            </Link>
            .
          </p>
        ) : (
          <ul className="space-y-2">
            {services.map((t) => (
              <li key={t.id}>
                <Link href={`/portal/new/${t.id}`} className="font-medium text-indigo-700 hover:underline">
                  {t.name}
                </Link>
                {t.description ? <p className="text-sm text-slate-600">{t.description}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}
    </div>
  );
}

async function MyRequestHits({ userId, q }: { userId: string; q: string }) {
  const n = Number(q.replace(/^[A-Za-z]+-/, ""));
  const rows = await db.request.findMany({
    where: { AND: [await portalVisibleWhere(userId), { OR: [{ subject: { contains: q, mode: "insensitive" } }, ...(Number.isInteger(n) && n > 0 ? [{ number: n }] : [])] }] },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { number: true, subject: true, status: { select: { name: true } } },
  });
  return (
    <section>
      <h2 className="mb-2 font-semibold">My requests</h2>
      {rows.length === 0 ? <p className="text-sm text-slate-500">None of your requests match.</p> : null}
      <ul className="space-y-1 text-sm">
        {rows.map((r) => (
          <li key={r.number}>
            <Link href={`/portal/requests/${r.number}`} className="font-medium text-indigo-700 hover:underline">
              {r.subject}
            </Link>{" "}
            <span className="text-xs text-slate-500">({r.status.name})</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function AnnouncementHits({ q }: { q: string }) {
  const now = new Date();
  const rows = await db.announcement.findMany({
    where: { showToRequesters: true, startsAt: { lte: now }, AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, { OR: [{ title: { contains: q, mode: "insensitive" } }, { body: { contains: q, mode: "insensitive" } }] }] },
    orderBy: { startsAt: "desc" },
    take: 5,
  });
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="mb-2 font-semibold">Announcements</h2>
      <ul className="space-y-2 text-sm">
        {rows.map((a) => (
          <li key={a.id}>
            <div className="font-medium">{a.title}</div>
            <p className="line-clamp-2 text-slate-600">{a.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
