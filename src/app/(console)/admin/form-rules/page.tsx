import Link from "next/link";
import type { FormRuleModule } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { MODULE_LABEL } from "@/lib/form-rule-modules";

const SCOPE = { ALL: "All requests", INCIDENT: "Incidents", SERVICE_REQUEST: "Service requests" } as const;
const MODULES: FormRuleModule[] = ["REQUEST", "PROBLEM", "CHANGE", "RELEASE"];

export default async function FormRulesAdmin({ searchParams }: PageProps<"/admin/form-rules">) {
  await requireAdmin("admin.templates");
  const sp = await searchParams;
  const mod = MODULES.find((m) => m === sp.module) ?? "REQUEST";
  const rows = await db.formRule.findMany({ where: { module: mod }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { template: { select: { name: true } } } });
  // Templates of the other modules are named by id on the rule; load their names.
  const ids = rows.map((r) => r.moduleTemplateId).filter((x): x is string => Boolean(x));
  const names = new Map<string, string>(
    ids.length
      ? (mod === "PROBLEM"
          ? await db.problemTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
          : mod === "CHANGE"
            ? await db.changeTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
            : await db.releaseTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
        ).map((t) => [t.id, t.name])
      : [],
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Form rules"
        description="Show, hide, require or fill in fields on the incident, service request, problem, change and release forms while people fill them in. The same rules are checked again when the form is saved."
        actions={<ButtonLink href={`/admin/form-rules/new?module=${mod}`}>New form rule</ButtonLink>}
      />
      <nav className="flex gap-1 border-b border-sd-border text-sm" aria-label="Form rule modules">
        {MODULES.map((m) => (
          <Link
            key={m}
            href={`/admin/form-rules?module=${m}`}
            aria-current={mod === m ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 ${mod === m ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {MODULE_LABEL[m]}
          </Link>
        ))}
      </nav>
      <Table head={["Name", "Applies to", "Runs on", "Order", ""]} empty="No form rules yet.">
        {rows.map((r) => (
          <tr key={r.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/form-rules/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                {r.name}
              </Link>
            </Td>
            <Td>
              {mod === "REQUEST"
                ? r.template
                  ? `Template: ${r.template.name}`
                  : SCOPE[r.scope]
                : r.moduleTemplateId
                  ? `Template: ${names.get(r.moduleTemplateId) ?? "removed template"}`
                  : "Every template"}
            </Td>
            <Td>{[r.onCreate ? "New form" : "", r.onEdit ? "Edit form" : ""].filter(Boolean).join(", ") || "—"}</Td>
            <Td className="tabular-nums">{r.sortOrder}</Td>
            <Td>{r.isActive ? null : <Badge color="#94a3b8">Inactive</Badge>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
