import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 50;

/**
 * Technicians > Add from existing people: the requesters already in the desk (people synced from
 * Microsoft Entra, those who signed in with Microsoft, imported or added by hand), to make one a
 * technician without typing them in again. "Make technician" opens their page as the technician
 * form; Save turns them into one.
 */
export default async function PromotePage({ searchParams }: PageProps<"/admin/users/promote">) {
  await requireAdmin("admin.users");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);
  const where: Prisma.UserWhereInput = {
    userType: "REQUESTER",
    anonymizedAt: null,
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [people, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, name: true, email: true, jobTitle: true, isActive: true, entraOid: true, department: { select: { name: true } } },
    }),
    db.user.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (p: number) => `?${q ? `q=${encodeURIComponent(q)}&` : ""}page=${p}`;

  return (
    <div>
      <PageHeader
        back={{ href: "/admin/users?type=TECHNICIAN", label: "Technicians" }}
        title="Add a technician from existing people"
        description={`${total} ${total === 1 ? "person" : "people"} who are requesters now, such as staff synced from Microsoft. Pick one to make them a technician.`}
      />
      <form className="mb-4 flex gap-2">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search name or email"
          aria-label="Search people"
          className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <Table head={["Name", "Email", "Department", "Job title", "Signs in", ""]}>
        {people.map((p) => (
          <tr key={p.id} className="hover:bg-slate-50">
            <Td>
              <Link href={`/admin/users/${p.id}`} className="font-medium text-indigo-700 hover:underline">
                {p.name}
              </Link>
              {p.isActive ? null : (
                <>
                  {" "}
                  <Badge color="#94a3b8">Inactive</Badge>
                </>
              )}
            </Td>
            <Td>{p.email}</Td>
            <Td>{p.department?.name ?? "—"}</Td>
            <Td>{p.jobTitle ?? "—"}</Td>
            <Td>{p.entraOid ? <Badge color="#0ea5e9">Microsoft</Badge> : "Password"}</Td>
            <Td>
              <ButtonLink href={`/admin/users/${p.id}?as=technician`} variant="secondary" aria-label={`Make ${p.name} a technician`}>
                Make technician
              </ButtonLink>
            </Td>
          </tr>
        ))}
      </Table>
      {people.length === 0 ? <p className="mt-4 text-sm text-slate-500">{q ? "No requester matches." : "No requesters yet. Sync users from Entra (Setup > Sign in with Microsoft) or add them first."}</p> : null}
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
