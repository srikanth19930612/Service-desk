import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 50;

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  await requireAdmin("admin.users");
  const sp = await searchParams;
  const type = sp.type === "REQUESTER" ? "REQUESTER" : "TECHNICIAN";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);

  const where: Prisma.UserWhereInput = {
    userType: type,
    ...(q
      ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] }
      : {}),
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
  const qs = (p: number) => `?type=${type}${q ? `&q=${encodeURIComponent(q)}` : ""}&page=${p}`;

  return (
    <div>
      <PageHeader
        title={title}
        description={`${total} ${title.toLowerCase()}`}
        actions={
          <div className="flex gap-2">
            <ButtonLink href="/admin/users/import" variant="secondary">
              Import from CSV
            </ButtonLink>
            <ButtonLink href={`/admin/users/new?type=${type}`}>New {type === "TECHNICIAN" ? "technician" : "requester"}</ButtonLink>
          </div>
        }
      />
      <form className="mb-4 flex gap-2">
        <input type="hidden" name="type" value={type} />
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
              <Link href={`/admin/users/${u.id}`} className="font-medium text-indigo-700 hover:underline">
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
          {page > 1 ? <Link href={qs(page - 1)} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={qs(page + 1)} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
