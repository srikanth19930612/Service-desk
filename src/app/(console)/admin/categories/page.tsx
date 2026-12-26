import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

export default async function CategoriesPage() {
  await requireAdmin("admin.helpdesk");
  const categories = await db.category.findMany({
    orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    include: {
      defaultGroup: true,
      defaultTechnician: true,
      subCategories: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { items: true } } } },
    },
  });
  return (
    <div>
      <PageHeader
        title="Categories"
        description="Three levels: category, sub category and item. Requesters pick them on the portal's form, where an item reads Issue type (incidents) or Requested service (service requests). A category can route requests to a default group or technician."
        actions={<ButtonLink href="/admin/categories/new">New category</ButtonLink>}
      />
      <Table head={["Category", "Sub categories", "Default group", "Default technician", "Status"]}>
        {categories.map((c) => (
          <tr key={c.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/categories/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                {c.name}
              </Link>
            </Td>
            <Td className="text-slate-600">
              {c.subCategories.map((s) => `${s.name}${s._count.items ? ` (${s._count.items})` : ""}`).join(", ") || "—"}
            </Td>
            <Td>{c.defaultGroup?.name ?? "—"}</Td>
            <Td>{c.defaultTechnician?.name ?? "—"}</Td>
            <Td>{c.isActive ? <Badge color="#16a34a">Active</Badge> : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
