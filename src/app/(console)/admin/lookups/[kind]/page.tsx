import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { LOOKUPS } from "@/lib/lookups";

export default async function LookupList({ params }: PageProps<"/admin/lookups/[kind]">) {
  const { kind } = await params;
  const config = LOOKUPS[kind];
  if (!config) notFound();
  await requireAdmin(config.area);
  const rows = await config.delegate().findMany({ orderBy: config.orderBy });
  const fields = config.columns.map((c) => config.fields.find((f) => f.name === c)!);
  const refLabels = new Map<string, string>(
    (await Promise.all(fields.filter((f) => f.type === "ref").map((f) => (f.type === "ref" ? f.load() : [])))).flat().map((o) => [o.value, o.label]),
  );

  return (
    <div>
      <PageHeader
        title={config.title}
        description={config.description}
        actions={<ButtonLink href={`/admin/lookups/${kind}/new`}>New {config.singular}</ButtonLink>}
      />
      <Table head={fields.map((f) => f.label)} empty={`No ${config.title.toLowerCase()} yet.`}>
        {rows.map((row) => (
          <tr key={row.id} className="hover:bg-slate-50">
            {fields.map((f, i) => {
              const value = row[f.name];
              let content: React.ReactNode = value == null || value === "" ? "—" : String(value);
              if (f.type === "checkbox") content = value ? "Yes" : "No";
              if (f.type === "color" && value) content = <Badge color={String(value)}>{String(value)}</Badge>;
              if (f.type === "select") content = f.options.find((o) => o.value === value)?.label ?? content;
              if (f.type === "ref") content = value ? (refLabels.get(String(value)) ?? "—") : "—";
              return (
                <Td key={f.name}>
                  {i === 0 ? (
                    <Link href={`/admin/lookups/${kind}/${row.id}`} className="font-medium text-indigo-700 hover:underline">
                      {content}
                    </Link>
                  ) : (
                    content
                  )}
                </Td>
              );
            })}
          </tr>
        ))}
      </Table>
    </div>
  );
}
