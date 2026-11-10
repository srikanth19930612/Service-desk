import Link from "next/link";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";

type Row = { id: string; name: string; isActive: boolean; description: string | null };

function Section({ title, kind, rows, newLabel }: { title: string; kind: string; rows: Row[]; newLabel: string }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <ButtonLink href={`/admin/operations-templates/${kind}-new`} variant="secondary">
          {newLabel}
        </ButtonLink>
      </div>
      <Table head={["Name", "About", ""]} empty="None yet.">
        {rows.map((t) => (
          <tr key={t.id}>
            <Td>
              <Link href={`/admin/operations-templates/${kind}-${t.id}`} className="font-medium text-indigo-700 hover:underline">
                {t.name}
              </Link>
            </Td>
            <Td className="text-slate-600">{t.description ?? ""}</Td>
            <Td>{t.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

export default async function OperationsTemplatesAdmin() {
  await requireAdmin("admin.assets");
  const order = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
  const select = { id: true, name: true, isActive: true, description: true };
  const [projects, purchases, contracts] = await Promise.all([
    db.projectTemplate.findMany({ orderBy: order, select }),
    db.purchaseTemplate.findMany({ orderBy: order, select }),
    db.contractTemplate.findMany({ orderBy: order, select }),
  ]);
  return (
    <div className="space-y-8">
      <PageHeader title="Project, purchase order and contract templates" description="Starting points offered on the New project, New purchase order and New contract pages." />
      <Section title="Project templates" kind="project" rows={projects} newLabel="New project template" />
      <Section title="Purchase order templates" kind="purchase" rows={purchases} newLabel="New purchase order template" />
      <Section title="Contract templates" kind="contract" rows={contracts} newLabel="New contract template" />
    </div>
  );
}
