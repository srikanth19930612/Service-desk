import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { consumableWhereFor } from "@/lib/consumables";
import { db } from "@/lib/db";

const LIMIT = 500;

export default async function ConsumablesPage({ searchParams }: PageProps<"/assets/consumables">) {
  const user = await requireUser();
  const scope = consumableWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const low = sp.view === "low";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const all = await db.consumable.findMany({
    where: { AND: [scope, q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { category: { contains: q, mode: "insensitive" } }] } : {}] },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    take: LIMIT,
    include: { site: { select: { name: true } } },
  });
  const isLow = (c: (typeof all)[number]) => c.reorderLevel > 0 && c.quantity <= c.reorderLevel;
  const rows = low ? all.filter(isLow) : all;
  const lowCount = all.filter(isLow).length;
  return (
    <div className="space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <PageHeader
        title="Consumables"
        description="Stock kept by count: toner, cables, mice. Receive what arrives, issue what goes out, recount when needed."
        actions={can(user, "assets", "create") ? <ButtonLink href="/assets/consumables/new">New consumable</ButtonLink> : null}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link href="/assets/consumables" aria-current={!low ? "page" : undefined} className={`rounded-md px-2.5 py-1 ${!low ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
          All
        </Link>
        <Link
          href="/assets/consumables?view=low"
          aria-current={low ? "page" : undefined}
          className={`rounded-md px-2.5 py-1 ${low ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
        >
          Low stock ({lowCount})
        </Link>
        <form className="ml-auto flex gap-2">
          {low ? <input type="hidden" name="view" value="low" /> : null}
          <input name="q" defaultValue={q} placeholder="Name or category" aria-label="Search consumables" className="rounded-md border border-slate-300 px-3 py-1.5" />
          <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5">Search</button>
        </form>
      </div>
      <Table head={["Name", "Category", "Site", "In stock", "Reorder at"]} empty={low ? "Nothing is low on stock." : "No consumables yet."}>
        {rows.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={`/assets/consumables/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                {c.name}
              </Link>
              {c.isActive ? null : <span className="ml-2 text-xs text-slate-500">(inactive)</span>}
            </Td>
            <Td>{c.category ?? "—"}</Td>
            <Td>{c.site?.name ?? "—"}</Td>
            <Td className={`tabular-nums ${isLow(c) ? "font-medium text-red-700" : ""}`}>
              {c.quantity} {c.unit}
              {isLow(c) ? <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-xs">Low</span> : null}
            </Td>
            <Td className="tabular-nums">{c.reorderLevel || "—"}</Td>
          </tr>
        ))}
      </Table>
      {all.length === LIMIT ? <p className="text-sm text-slate-500">Showing the first {LIMIT}. Search to narrow the list.</p> : null}
    </div>
  );
}
