import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const VIEWS = { open: "Open", mine: "My releases", closed: "Closed", all: "All", trash: "Trash" } as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;

export default async function ReleasesPage({ searchParams }: PageProps<"/releases">) {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const byView: Record<View, Prisma.ReleaseWhereInput> = {
    open: { completedAt: null },
    mine: { completedAt: null, OR: [{ managerId: user.id }, { engineerId: user.id }, { devHeadId: user.id }, { qaManagerId: user.id }, { uatOwnerId: user.id }, { reviewerId: user.id }] },
    closed: { completedAt: { not: null } },
    all: {},
    trash: {},
  };
  const deleteScope = releaseWhereFor(user, "delete");
  const base: Prisma.ReleaseWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = q.match(/(\d+)\s*$/)?.[1];
  const search: Prisma.ReleaseWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: Number(num) }] : [])] } : {};
  const where: Prisma.ReleaseWhereInput = { AND: [base, byView[view], search] };
  const [rows, total, settings] = await Promise.all([
    db.release.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { status: { select: { name: true, color: true } }, manager: { select: { name: true } }, _count: { select: { changes: true } } },
    }),
    db.release.count({ where }),
    getSetting("itsm"),
  ]);

  return (
    <div>
      <PageHeader
        title="Releases"
        description="Changes built, tested and deployed together."
        actions={can(user, "releases", "create") ? <ButtonLink href="/releases/new">New release</ButtonLink> : null}
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Release views">
        {(Object.keys(VIEWS) as View[])
          .filter((v) => v !== "trash" || deleteScope)
          .map((v) => (
            <Link
              key={v}
              href={`/releases?view=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {VIEWS[v]}
            </Link>
          ))}
      </nav>
      <form className="mb-4 flex gap-2">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={q} placeholder="Search by title or number" aria-label="Search releases" className="w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <Table head={["ID", "Title", "Stage / status", "Changes", "Scheduled", "Release manager"]} empty="No releases here.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap text-slate-500">
              {settings.releasePrefix}
              {r.number}
            </Td>
            <Td>
              <Link href={`/releases/${r.number}`} className="font-medium text-indigo-700 hover:underline">
                {r.title}
              </Link>
            </Td>
            <Td>
              <div className="text-xs text-slate-500">{RELEASE_STAGE_LABEL[r.stage] ?? r.stage}</div>
              <Badge color={r.status.color}>{r.status.name}</Badge>
            </Td>
            <Td className="tabular-nums">{r._count.changes}</Td>
            <Td className="whitespace-nowrap text-xs">{r.scheduledStart ? formatDateTime(r.scheduledStart) : "—"}</Td>
            <Td>{r.manager?.name ?? "—"}</Td>
          </tr>
        ))}
      </Table>
      {total > PAGE_SIZE ? (
        <p className="mt-4 text-sm">
          {page > 1 ? <Link href={`/releases?view=${view}&page=${page - 1}`} className="mr-3 text-indigo-700">← Previous</Link> : null}
          Page {page} of {Math.ceil(total / PAGE_SIZE)}
          {page * PAGE_SIZE < total ? <Link href={`/releases?view=${view}&page=${page + 1}`} className="ml-3 text-indigo-700">Next →</Link> : null}
        </p>
      ) : null}
    </div>
  );
}
