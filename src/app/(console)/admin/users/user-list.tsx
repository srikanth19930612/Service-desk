import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { DensitySwitch } from "@/components/density-switch";
import { ToolbarSearch } from "@/components/screens-client";
import { TableSettings } from "@/components/table-settings";
import { db } from "@/lib/db";
import { BOUNCE_TEXT } from "@/lib/mail/bounce";
import { undeliverable } from "@/lib/mail/undelivered";
import { listDensityFor } from "@/lib/list-refresh-store";
import { inIdOrder, pageSizeOf, sortDirOf, sortKeyOf, sortedIdsBy, type SortColumn } from "@/lib/list-table";

const PAGE_SIZE = 50;

// Phase 412: what Table settings can sort the people by. Only requesters show a job title.
const SORTS = {
  name: { label: "Name", field: "name" },
  email: { label: "Email", field: "email" },
  site: { label: "Site", field: "site.name" },
  department: { label: "Department", field: "department.name" },
} satisfies Record<string, SortColumn>;
const REQUESTER_SORTS = { ...SORTS, jobTitle: { label: "Job title", field: "jobTitle" } } satisfies Record<string, SortColumn>;

/** The ids of everyone listed, by one column: people without a value last, ties by name. */
async function sortedIds(where: Prisma.UserWhereInput, sort: keyof typeof REQUESTER_SORTS, dir: "asc" | "desc") {
  const rows = await db.user.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, email: true, jobTitle: true, site: { select: { name: true } }, department: { select: { name: true } } },
  });
  const valueOf = (u: (typeof rows)[number]) => (sort === "site" ? u.site?.name : sort === "department" ? u.department?.name : u[sort]) || null;
  return sortedIdsBy(rows.map((u, i) => ({ id: u.id, number: -i, value: valueOf(u) })), dir);
}
/**
 * The list of technicians or requesters with search and pages. Setup > Users shows both; the
 * console's Requesters tab shows requesters at /requesters. `from` goes on each person's link,
 * so their page leads back to the list it was opened from. The caller checks the permission.
 * Phase 412: Table settings, with each viewer's own row spacing. Phase 428: the requesters' spacing
 * also has a switch of its own on the page.
 */
export async function UserList({
  type,
  q,
  page,
  from,
  viewerId,
  table,
}: {
  type: "TECHNICIAN" | "REQUESTER";
  q: string;
  page: number;
  from?: "requesters";
  /** Whose row spacing the list has. */
  viewerId: string;
  /** Table settings' values from the address, as they came. */
  table: { sort?: unknown; dir?: unknown; size?: unknown };
}) {
  const densityList = type === "TECHNICIAN" ? "technicians" : "requesters";
  const sorts: Partial<typeof REQUESTER_SORTS> & typeof SORTS = type === "TECHNICIAN" ? SORTS : REQUESTER_SORTS;
  const sort = sortKeyOf(REQUESTER_SORTS, table.sort);
  const by = sort && sort in sorts ? sort : null;
  const dir = sortDirOf(table.dir) ?? "asc";
  const size = pageSizeOf(table.size, PAGE_SIZE);
  const where: Prisma.UserWhereInput = {
    userType: type,
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const include = { site: true, department: true, roles: { include: { role: true } } } as const;
  const ids = by ? await sortedIds(where, by, dir) : null;
  const pageIds = ids?.slice((page - 1) * size, page * size);
  const [users, total, density] = await Promise.all([
    pageIds
      ? db.user.findMany({ where: { id: { in: pageIds } }, include }).then((rows) => inIdOrder(pageIds, rows))
      : db.user.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * size, take: size, include }),
    ids ? ids.length : db.user.count({ where }),
    listDensityFor(viewerId, densityList),
  ]);
  // Phase 449: whose address the last mail did not reach.
  const unreached = await undeliverable(users.map((u) => u.email));
  const title = type === "TECHNICIAN" ? "Technicians" : "Requesters";
  const pages = Math.max(1, Math.ceil(total / size));
  // The tab's own address carries no type; Setup's list says which one it is.
  const typed: Record<string, string> = from ? {} : { type };
  const settings: Record<string, string> = { ...(by ? { sort: by, dir } : {}), ...(size !== PAGE_SIZE ? { size: String(size) } : {}) };
  const qs = (p: number) => `?${new URLSearchParams({ ...typed, ...(q ? { q } : {}), ...settings, page: String(p) })}`;
  const userHref = (id: string) => `/admin/users/${id}${from ? `?from=${from}` : ""}`;

  return (
    <div>
      <PageHeader
        title={title}
        description={`${total} ${title.toLowerCase()}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/admin/users/import" variant="secondary">
              Import from CSV
            </ButtonLink>
            {type === "TECHNICIAN" ? (
              <ButtonLink href="/admin/users/promote" variant="secondary">
                Add from existing people
              </ButtonLink>
            ) : null}
            <ButtonLink href={`/admin/users/new?type=${type}`}>New {type === "TECHNICIAN" ? "technician" : "requester"}</ButtonLink>
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        {/* Phase 425: the same magnifier search as the other lists; it looks in names and emails. */}
        <ToolbarSearch label="Search users" value={q} keep={{ ...typed, ...settings }} />
        {type === "REQUESTER" ? <DensitySwitch list={densityList} density={density} /> : null}
        <div>
          <TableSettings
            action={from ? "/requesters" : "/admin/users"}
            sorts={sorts as Record<string, SortColumn>}
            sort={by}
            dir={dir}
            size={size}
            defaultSize={PAGE_SIZE}
            keep={{ ...typed, q }}
            defaultOrder="Name, A to Z"
            density={density}
            densityList={densityList}
          />
        </div>
      </div>
      <Table compact={density === "compact"} head={["Name", "Email", "Site", "Department", type === "TECHNICIAN" ? "Roles" : "Job title", "Status"]}>
        {users.map((u) => (
          <tr key={u.id} className="hover:bg-slate-50">
            <Td>
              <Link href={userHref(u.id)} className="font-medium text-indigo-700 hover:underline">
                {u.name}
              </Link>
            </Td>
            <Td>
              {u.email}
              {unreached.has(u.email.toLowerCase()) ? (
                <span className="ml-2" title={BOUNCE_TEXT[unreached.get(u.email.toLowerCase())!.kind]}>
                  <Badge color="#dc2626">Emails do not arrive</Badge>
                </span>
              ) : null}
            </Td>
            <Td>{u.site?.name ?? "—"}</Td>
            <Td>{u.department?.name ?? "—"}</Td>
            <Td>{type === "TECHNICIAN" ? u.roles.map((r) => r.role.name).join(", ") : (u.jobTitle ?? "—")}</Td>
            <Td>
              {!u.isActive ? (
                <Badge color="#94a3b8">Inactive</Badge>
              ) : !u.loginEnabled ? (
                <Badge color="#f59e0b">No login</Badge>
              ) : !u.passwordHash ? (
                <Badge color="#0ea5e9">Invited</Badge>
              ) : (
                <Badge color="#16a34a">Active</Badge>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={qs(page - 1)} className="text-indigo-700">
              ← Previous
            </Link>
          ) : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={qs(page + 1)} className="text-indigo-700">
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
