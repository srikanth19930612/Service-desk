import Link from "next/link";
import { notFound } from "next/navigation";
import { listToolButton, Paging } from "@/components/screens";
import { Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { LOOKUPS } from "@/lib/lookups";

type Row = { id: string; [key: string]: unknown };

export default async function LookupList({ params }: PageProps<"/admin/lookups/[kind]">) {
  const { kind } = await params;
  const config = LOOKUPS[kind];
  if (!config) notFound();
  await requireAdmin(config.area);
  const rows = await config.delegate().findMany({ orderBy: config.orderBy });
  // A grouped list drops the column it is grouped by: each group has a heading row instead.
  const group = config.groupBy ? config.fields.find((f) => f.name === config.groupBy) : undefined;
  const fields = config.columns.filter((c) => c !== group?.name).map((c) => config.fields.find((f) => f.name === c)!);
  const refLabels = new Map<string, string>(
    (await Promise.all(fields.filter((f) => f.type === "ref").map((f) => (f.type === "ref" ? f.load() : [])))).flat().map((o) => [o.value, o.label]),
  );

  const line = (row: Row) => (
    <tr key={row.id}>
      {fields.map((f, i) => {
        const value = row[f.name];
        let content: React.ReactNode = value == null || value === "" ? "—" : String(value);
        if (f.type === "checkbox") content = value ? "Yes" : "No";
        if (f.type === "color" && value) {
          // A short bar of the colour, as the reference shows it; the code is there for screen readers.
          content = (
            <>
              <span className="inline-block h-[5px] w-5 rounded-sm align-middle" style={{ backgroundColor: String(value) }} title={String(value)} aria-hidden />
              <span className="sr-only">{String(value)}</span>
            </>
          );
        }
        if (f.type === "select") content = f.options.find((o) => o.value === value)?.label ?? content;
        if (f.type === "ref") content = value ? (refLabels.get(String(value)) ?? "—") : "—";
        return (
          <Td key={f.name}>
            {i === 0 ? (
              <Link href={`/admin/lookups/${kind}/${row.id}`} className="font-normal text-sd-text hover:underline">
                {content}
              </Link>
            ) : (
              content
            )}
          </Td>
        );
      })}
    </tr>
  );

  // Groups follow the order of the field's choices; values outside them come last.
  const groups =
    group?.type === "select"
      ? [...group.options, ...[...new Set(rows.map((r) => String(r[group.name] ?? "")))].filter((v) => !group.options.some((o) => o.value === v)).map((v) => ({ value: v, label: v || "—" }))]
      : null;
  const body = groups
    ? groups.flatMap((g) => {
        const members = rows.filter((r) => String(r[group!.name] ?? "") === g.value);
        return members.length
          ? [
              <tr key={`group-${g.value}`}>
                <td colSpan={fields.length} className="bg-sd-canvas px-3 py-2 text-[0.8667rem] font-semibold text-sd-text">
                  {group!.label} : {g.label}
                </td>
              </tr>,
              ...members.map(line),
            ]
          : [];
      })
    : rows.map(line);

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-[1.0667rem] font-normal text-sd-title">{config.title}</h1>
        <p className="text-[0.8rem] text-sd-muted">{config.description}</p>
      </div>
      <div className="mb-2 mt-3 flex flex-wrap items-center gap-2">
        <Link href={`/admin/lookups/${kind}/new`} className={listToolButton}>
          New {config.singular}
        </Link>
        <div className="ml-auto">
          <Paging total={rows.length} page={1} size={Math.max(1, rows.length)} hrefFor={() => `/admin/lookups/${kind}`} />
        </div>
      </div>
      <Table flush head={fields.map((f) => f.label)} empty={`No ${config.title.toLowerCase()} yet.`}>
        {body}
      </Table>
    </div>
  );
}
