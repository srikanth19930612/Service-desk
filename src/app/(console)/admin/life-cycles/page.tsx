import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

const MODULES = [
  ["request", "Request"],
  ["problem", "Problem"],
  ["asset", "Asset"],
] as const;

const DESCRIPTION = {
  request: "A life cycle lists the status changes a request may make, who may make each one and what must be filled in first. Attach it to request templates; requests from other templates change status freely.",
  problem: "The status changes a problem may make, shown as buttons on the problem. Attach it to problem templates; problems keep their template's cycle until it is revoked on the problem.",
  asset: "The state changes an asset may make. A cycle applies to the product types it names, or to every asset when it names none.",
};

export default async function LifeCyclesAdmin({ searchParams }: PageProps<"/admin/life-cycles">) {
  const sp = await searchParams;
  const mod = MODULES.find(([k]) => k === sp.module)?.[0] ?? "request";
  await requireAdmin(mod === "asset" ? "admin.assets" : "admin.helpdesk");
  const rows =
    mod === "request"
      ? (
          await db.lifeCycle.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { transitions: true } }, templates: { select: { name: true }, orderBy: { name: "asc" } } } })
        ).map((c) => ({ id: c.id, href: `/admin/life-cycles/${c.id}`, name: c.name, description: c.description, moves: c._count.transitions, usedBy: c.templates.map((t) => t.name).join(", "), isActive: c.isActive }))
      : mod === "problem"
        ? (
            await db.problemLifeCycle.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { transitions: true, problems: true } }, templates: { select: { name: true }, orderBy: { name: "asc" } } } })
          ).map((c) => ({ id: c.id, href: `/admin/life-cycles/problem/${c.id}`, name: c.name, description: c.description, moves: c._count.transitions, usedBy: [c.templates.map((t) => t.name).join(", "), c._count.problems ? `${c._count.problems} problem(s)` : ""].filter(Boolean).join("; "), isActive: c.isActive }))
        : await (async () => {
            const [cycles, types] = await Promise.all([db.assetLifeCycle.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { transitions: true } } } }), db.productType.findMany({ select: { id: true, name: true } })]);
            const typeName = new Map(types.map((t) => [t.id, t.name]));
            return cycles.map((c) => ({ id: c.id, href: `/admin/life-cycles/asset/${c.id}`, name: c.name, description: c.description, moves: c._count.transitions, usedBy: c.productTypeIds.length ? c.productTypeIds.map((t) => typeName.get(t) ?? "Removed type").join(", ") : "Every product type", isActive: c.isActive }));
          })();
  const newHref = mod === "request" ? "/admin/life-cycles/new" : `/admin/life-cycles/${mod}/new`;

  return (
    <div className="space-y-4">
      <PageHeader title="Life cycles" description={DESCRIPTION[mod]} actions={<ButtonLink href={newHref}>New life cycle</ButtonLink>} />
      <nav className="flex gap-1 border-b border-sd-border text-sm" aria-label="Life cycle modules">
        {MODULES.map(([key, label]) => (
          <Link
            key={key}
            href={`/admin/life-cycles?module=${key}`}
            aria-current={mod === key ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${mod === key ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Table head={["Life cycle", "Moves", mod === "asset" ? "Applies to" : "Used by", ""]} empty="No life cycles yet.">
        {rows.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={c.href} className="font-medium text-indigo-700 hover:underline">
                {c.name}
              </Link>
              {c.description ? <p className="text-xs text-slate-500">{c.description}</p> : null}
            </Td>
            <Td className="tabular-nums">{c.moves}</Td>
            <Td>{c.usedBy || <span className="text-slate-400">None</span>}</Td>
            <Td>{c.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
