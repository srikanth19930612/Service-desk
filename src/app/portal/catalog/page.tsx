import { moneyFormatter } from "@/lib/money";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { loadPortalProfile, visibleTemplates } from "@/lib/portal";
import { getSetting } from "@/lib/settings";

export default async function CatalogPage({ searchParams }: PageProps<"/portal/catalog">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase() : "";
  const categoryId = typeof sp.category === "string" ? sp.category : "";
  const [portal, templates] = await Promise.all([getSetting("portal"), visibleTemplates(await loadPortalProfile(user.id))]);

  const matches = templates.filter(
    (t) =>
      (!categoryId || t.serviceCategoryId === categoryId) &&
      (!q || `${t.name} ${t.description ?? ""} ${t.serviceCategory?.name ?? ""}`.toLowerCase().includes(q)),
  );
  const groups = new Map<string, { title: string; description: string | null; items: typeof matches }>();
  for (const t of matches) {
    const key = t.serviceCategory?.id ?? (t.kind === "INCIDENT" ? "__incidents" : "__other");
    const title = t.serviceCategory?.name ?? (t.kind === "INCIDENT" ? "Report a problem" : "Other requests");
    const g = groups.get(key) ?? { title, description: t.serviceCategory?.description ?? null, items: [] };
    g.items.push(t);
    groups.set(key, g);
  }
  const categories = new Map(templates.filter((t) => t.serviceCategory).map((t) => [t.serviceCategory!.id, t.serviceCategory!.name]));

  return (
    <div>
      <PageHeader title="Raise a request" description="Pick the service that matches what you need." />
      <form className="mb-6 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search services" aria-label="Search services" className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <select name="category" defaultValue={categoryId} aria-label="Category" className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
          <option value="">All categories</option>
          {[...categories].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      {groups.size === 0 ? <p className="text-sm text-slate-500">No services match your search.</p> : null}
      <div className="space-y-8">
        {[...groups.values()].map((g) => (
          <section key={g.title}>
            <h2 className="text-lg font-semibold">{g.title}</h2>
            {g.description ? <p className="mb-3 text-sm text-slate-600">{g.description}</p> : <div className="mb-3" />}
            <div className="grid gap-3 sm:grid-cols-2">
              {g.items.map((t) => (
                <Link key={t.id} href={`/portal/new/${t.id}`} className="rounded-lg border border-slate-200 bg-white p-4 hover:border-indigo-300">
                  <div className="font-medium">{t.name}</div>
                  {t.description ? <p className="mt-1 text-sm text-slate-600">{t.description}</p> : null}
                  {portal.showCosts && t.cost ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Cost: {money(t.cost)}
                      {t.costNote ? ` · ${t.costNote}` : ""}
                    </p>
                  ) : null}
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
