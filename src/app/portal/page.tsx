import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalProfile, portalRequestWhere, portalStatus, visibleTemplates } from "@/lib/portal";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

export default async function PortalHome() {
  const user = await requireUser();
  const profile = await loadPortalProfile(user.id);
  const now = new Date();
  const [portal, settings, templates, recent, announcements] = await Promise.all([
    getSetting("portal"),
    getSetting("requests"),
    visibleTemplates(profile),
    db.request.findMany({
      where: portalRequestWhere(user.id),
      orderBy: { lastActivityAt: "desc" },
      take: 5,
      include: { status: true },
    }),
    db.announcement.findMany({
      where: { showToRequesters: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      orderBy: { startsAt: "desc" },
      include: { type: { select: { name: true, color: true } } },
      take: 3,
    }),
  ]);
  const categories = new Map<string, { id: string; name: string; description: string | null; count: number }>();
  for (const t of templates) {
    if (!t.serviceCategory) continue;
    const c = categories.get(t.serviceCategory.id) ?? { id: t.serviceCategory.id, name: t.serviceCategory.name, description: t.serviceCategory.description, count: 0 };
    c.count++;
    categories.set(c.id, c);
  }
  const incident = templates.find((t) => t.kind === "INCIDENT" && t.isDefault) ?? templates.find((t) => t.kind === "INCIDENT");

  return (
    <div className="space-y-8">
      <section className="rounded-xl bg-indigo-600 px-6 py-8 text-white">
        <h1 className="text-2xl font-semibold">Hello {user.name.split(" ")[0]}. {portal.welcomeText}</h1>
        <form action="/portal/search" className="mt-4 flex max-w-xl gap-2">
          <input
            name="q"
            placeholder="Search services and help articles, e.g. laptop, VPN"
            aria-label="Search services and articles"
            className="flex-1 rounded-md border-0 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-400"
          />
          <button className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-indigo-700">Search</button>
        </form>
      </section>

      {announcements.length ? (
        <section className="space-y-2">
          {announcements.map((a) => (
            <Card key={a.id} className="border-amber-200 bg-amber-50 p-4">
              <div className="font-medium">
                {a.type ? <Badge color={a.type.color ?? undefined}>{a.type.name}</Badge> : null} {a.title}
              </div>
              <p className="mt-1 line-clamp-3 text-sm whitespace-pre-wrap text-slate-700">{a.body}</p>
            </Card>
          ))}
          <Link href="/portal/announcements" className="text-sm text-indigo-700 hover:underline">
            All announcements
          </Link>
        </section>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        {incident ? (
          <Link href={`/portal/new/${incident.id}`} className="rounded-lg border border-slate-200 bg-white p-5 hover:border-indigo-300">
            <div className="font-semibold">Report a problem</div>
            <p className="mt-1 text-sm text-slate-600">Something is broken or not working as it should.</p>
          </Link>
        ) : null}
        <Link href="/portal/catalog" className="rounded-lg border border-slate-200 bg-white p-5 hover:border-indigo-300">
          <div className="font-semibold">Request something</div>
          <p className="mt-1 text-sm text-slate-600">Browse the service catalog: equipment, access, software and more.</p>
        </Link>
      </section>

      {categories.size ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Service catalog</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {[...categories.values()].map((c) => (
              <Link key={c.id} href={`/portal/catalog?category=${c.id}`} className="rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300">
                <div className="font-medium">{c.name}</div>
                {c.description ? <p className="mt-1 line-clamp-2 text-sm text-slate-600">{c.description}</p> : null}
                <p className="mt-2 text-xs text-slate-400">{c.count} service{c.count === 1 ? "" : "s"}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">My recent requests</h2>
          <Link href="/portal/requests" className="text-sm text-indigo-700 hover:underline">
            View all
          </Link>
        </div>
        {recent.length === 0 ? (
          <p className="text-sm text-slate-500">You have not raised any requests yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {recent.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <Link href={`/portal/requests/${r.number}`} className="font-medium text-indigo-700 hover:underline">
                  {formatRef(r, settings)} · {r.subject}
                </Link>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge color={r.status.color}>{portalStatus(r.status)}</Badge>
                  {formatDateTime(r.lastActivityAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
