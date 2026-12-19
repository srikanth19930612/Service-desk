import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";

const PAGE_SIZE = 50;

/**
 * The list of technicians or requesters with search and pages. Setup > Users shows both; the
 * console's Requesters tab shows requesters at /requesters. `from` goes on each person's link,
 * so their page leads back to the list it was opened from. The caller checks the permission.
 */
export async function UserList({ type, q, page, from }: { type: "TECHNICIAN" | "REQUESTER"; q: string; page: number; from?: "requesters" }) {
  const where: Prisma.UserWhereInput = {
    userType: type,
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [users, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { site: true, department: true, roles: { include: { role: true } } },
    }),
    db.user.count({ where }),
  ]);
  const title = type === "TECHNICIAN" ? "Technicians" : "Requesters";
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // The tab's own address carries no type; Setup's list says which one it is.
  const qs = (p: number) => `?${from ? "" : `type=${type}&`}${q ? `q=${encodeURIComponent(q)}&` : ""}page=${p}`;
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
      <form className="mb-4 flex gap-2">
        {from ? null : <input type="hidden" name="type" value={type} />}
        <input
          name="q"
          defaultValue={q}
          placeholder="Search name or email"
          aria-label="Search users"
          className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <Table head={["Name", "Email", "Site", "Department", type === "TECHNICIAN" ? "Roles" : "Job title", "Status"]}>
        {users.map((u) => (
          <tr key={u.id} className="hover:bg-slate-50">
            <Td>
              <Link href={userHref(u.id)} className="font-medium text-indigo-700 hover:underline">
                {u.name}
              </Link>
            </Td>
            <Td>{u.email}</Td>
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
