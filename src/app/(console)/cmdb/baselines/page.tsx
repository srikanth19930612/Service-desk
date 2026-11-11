import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ListScreen, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { baselineConfigWhereFor, canManageBaselines, KIND_LABELS } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";
import { formatDateTime } from "@/lib/time";
import { deleteConfigAction } from "./actions";
import { CreationSwitch } from "./creation-switch";
import { deleteConfirm } from "./labels";

const PAGE_SIZE = 50;

export default async function BaselineConfigsPage({ searchParams }: PageProps<"/cmdb/baselines">) {
  const user = await requireUser();
  const where = baselineConfigWhereFor(user);
  if (!where) redirect("/forbidden");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);
  const filter = { AND: [where, q ? { name: { contains: q, mode: "insensitive" as const } } : {}] };
  const [rows, total] = await Promise.all([
    db.baselineConfiguration.findMany({
      where: filter,
      orderBy: { name: "asc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { createdBy: { select: { name: true } }, businessView: { select: { id: true, name: true } }, _count: { select: { baselines: true } } },
    }),
    db.baselineConfiguration.count({ where: filter }),
  ]);
  const manage = canManageBaselines(user);
  const qs = (n: number) => `/cmdb/baselines?${new URLSearchParams({ ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`;

  return (
    <ListScreen
      selector={
        <ViewSelector
          title="Baseline configurations"
          label="Baseline configurations"
          count={String(total)}
          crumbs={[
            { label: "CMDB", href: "/cmdb" },
            { label: "Baseline configurations", href: "/cmdb/baselines" },
          ]}
        />
      }
      toolbar={
        <>
          <ToolbarSearch label="Search baseline configurations" value={q} keep={{}} />
          {manage ? <NewSplitButton href="/cmdb/baselines/new" label="New baseline configuration" /> : null}
        </>
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={qs} />}
    >
      <Table
        flush
        head={["Name", "Baseline type", "Created", "Baselines", "Baseline creation", ...(manage ? [<span key="a" className="sr-only">Actions</span>] : [])]}
        empty={q ? "No baseline configurations match." : "No baseline configurations yet. A configuration says which CIs a baseline captures, so you can compare them later."}
      >
        {rows.map((c) => (
          <tr key={c.id}>
            <Td>
              <Link href={`/cmdb/baselines/${c.id}`} className={rowTitleLink}>
                {c.name}
              </Link>
              {c.description ? <p className="mt-0.5 line-clamp-1 text-xs text-sd-muted">{c.description}</p> : null}
            </Td>
            <Td>
              {KIND_LABELS[c.kind]}
              {c.kind === "BUSINESS_VIEW" ? <p className="mt-0.5 text-xs text-sd-muted">{c.businessView ? c.businessView.name : "Its business view was deleted"}</p> : null}
            </Td>
            <Td className="whitespace-nowrap">
              {formatDateTime(c.createdAt)}
              {c.createdBy ? <span className="text-sd-muted"> by {c.createdBy.name}</span> : null}
            </Td>
            <Td className="tabular-nums">{c._count.baselines}</Td>
            <Td>{manage ? <CreationSwitch id={c.id} on={c.isEnabled} label={`Baseline creation for ${c.name}`} /> : c.isEnabled ? "On" : "Off"}</Td>
            {manage ? (
              <Td className="text-right">
                <div className="flex items-center justify-end gap-2">
                  <Link href={`/cmdb/baselines/${c.id}/edit`} className="text-sm text-indigo-700 hover:underline" aria-label={`Edit ${c.name}`}>
                    Edit
                  </Link>
                  <ConfirmButton
                    action={deleteConfigAction.bind(null, c.id)}
                    label="Delete"
                    variant="ghost"
                    ariaLabel={`Delete ${c.name}`}
                    confirm={deleteConfirm(c.name, c._count.baselines)}
                  />
                </div>
              </Td>
            ) : null}
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
