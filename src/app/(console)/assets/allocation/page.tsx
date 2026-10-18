import Link from "next/link";
import { notFound } from "next/navigation";
import { Field, PageHeader, Select, Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/** Who holds which assets: one row per person, optionally for one department. */
export default async function AllocationPage({ searchParams }: PageProps<"/assets/allocation">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) notFound();
  const sp = await searchParams;
  const departmentId = typeof sp.department === "string" ? sp.department : "";
  const [assets, departments] = await Promise.all([
    db.asset.findMany({
      where: { AND: [scope, { userId: { not: null } }, departmentId ? { user: { departmentId } } : {}] },
      orderBy: { tag: "asc" },
      take: 5000,
      select: { id: true, tag: true, name: true, user: { select: { id: true, name: true, email: true, department: { select: { name: true } } } } },
    }),
    db.department.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const people = new Map<string, { name: string; email: string; department: string | null; assets: { id: string; tag: string; name: string }[] }>();
  for (const a of assets) {
    if (!a.user) continue;
    const p = people.get(a.user.id) ?? { name: a.user.name, email: a.user.email, department: a.user.department?.name ?? null, assets: [] };
    p.assets.push({ id: a.id, tag: a.tag, name: a.name });
    people.set(a.user.id, p);
  }
  const rows = [...people.entries()].sort((x, y) => y[1].assets.length - x[1].assets.length || x[1].name.localeCompare(y[1].name));
  return (
    <div className="space-y-4">
      <Link href="/assets" className="text-sm text-indigo-700 hover:underline">
        ← Assets
      </Link>
      <PageHeader title="Asset allocation" description={`${assets.length} assets held by ${rows.length} people.`} />
      <form method="get" className="flex items-end gap-2">
        <Field label="Department" name="department" id="alloc-department">
          <Select id="alloc-department" name="department" options={departments.map((d) => ({ value: d.id, label: d.name }))} placeholder="All departments" defaultValue={departmentId} />
        </Field>
        <button type="submit" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
          Show
        </button>
      </form>
      <Table head={["Person", "Department", "Assets", "Which"]} empty="Nobody holds an asset.">
        {rows.map(([id, p]) => (
          <tr key={id}>
            <Td>
              {p.name} <span className="text-xs text-slate-500">{p.email}</span>
            </Td>
            <Td>{p.department ?? ""}</Td>
            <Td className="tabular-nums">{p.assets.length}</Td>
            <Td className="text-xs">
              {p.assets.slice(0, 8).map((a) => (
                <Link key={a.id} href={`/assets/${a.id}`} className="mr-2 text-indigo-700 hover:underline" title={a.name}>
                  {a.tag}
                </Link>
              ))}
              {p.assets.length > 8 ? `+${p.assets.length - 8} more` : ""}
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
