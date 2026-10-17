import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const VIEWS = {
  open: "Open",
  mine: "Assigned to me",
  unassigned: "Unassigned",
  known: "Known errors",
  closed: "Closed",
  all: "All",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;
const DONE = ["RESOLVED", "CLOSED", "CANCELLED"] as const;

export default async function ProblemsPage({ searchParams }: PageProps<"/problems">) {
  const user = await requireUser();
  const scope = problemWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = Math.max(1, Number(sp.page) || 1);

  const byView: Record<View, Prisma.ProblemWhereInput> = {
    open: { status: { notIn: [...DONE] } },
    mine: { technicianId: user.id, status: { notIn: [...DONE] } },
    unassigned: { technicianId: null, status: { notIn: [...DONE] } },
    known: { knownError: true },
    closed: { status: { in: [...DONE] } },
    all: {},
    trash: {},
  };
  const deleteScope = problemWhereFor(user, "delete");
  const canDelete = Boolean(deleteScope);
  // The normal scopes hide deleted rows; the trash shows them within the delete scope.
  const base: Prisma.ProblemWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = q.match(/(\d+)\s*$/)?.[1];
  const search: Prisma.ProblemWhereInput = q
    ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: Number(num) }] : [])] }
    : {};
  const where: Prisma.ProblemWhereInput = { AND: [base, byView[view], search] };
  const [rows, total, settings] = await Promise.all([
    db.problem.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        priority: { select: { name: true, color: true } },
        technician: { select: { name: true } },
        _count: { select: { requests: true } },
      },
    }),
    db.problem.count({ where }),
    getSetting("itsm"),
  ]);
  const qs = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}) });
    for (const [k, v] of Object.entries(patch)) p.set(k, String(v));
    return `?${p}`;
  };

  return (
    <div>
      <PageHeader
        title="Problems"
        description="Root causes behind incidents, with workarounds and known errors."
        actions={can(user, "problems", "create") ? <ButtonLink href="/problems/new">New problem</ButtonLink> : null}
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Problem views">
        {(Object.keys(VIEWS) as View[])
          .filter((v) => v !== "trash" || canDelete)
          .map((v) => (
            <Link
              key={v}
              href={`/problems?view=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {VIEWS[v]}
            </Link>
          ))}
      </nav>
      <form className="mb-4 flex gap-2">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={q} placeholder="Search by title or number" aria-label="Search problems" className="w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <p className="mb-2 text-sm text-slate-500">
        {total} problem{total === 1 ? "" : "s"}
      </p>
      <Table head={["ID", "Title", "Status", "Priority", "Technician", "Requests", "Created"]} empty="No problems here.">
        {rows.map((p) => (
          <tr key={p.id}>
            <Td className="whitespace-nowrap text-slate-500">
              {settings.problemPrefix}
              {p.number}
            </Td>
            <Td>
              <Link href={`/problems/${p.number}`} className="font-medium text-indigo-700 hover:underline">
                {p.title}
              </Link>
              {p.knownError ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">Known error</span> : null}
            </Td>
            <Td>
              <Badge color={PROBLEM_STATUS_LABEL[p.status].color}>{PROBLEM_STATUS_LABEL[p.status].label}</Badge>
            </Td>
            <Td>{p.priority ? <Badge color={p.priority.color}>{p.priority.name}</Badge> : "—"}</Td>
            <Td>{p.technician?.name ?? "—"}</Td>
            <Td className="tabular-nums">{p._count.requests}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(p.createdAt)}</Td>
          </tr>
        ))}
      </Table>
      {total > PAGE_SIZE ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? <Link href={`/problems${qs({ page: page - 1 })}`} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {page} of {Math.ceil(total / PAGE_SIZE)}
          </span>
          {page * PAGE_SIZE < total ? <Link href={`/problems${qs({ page: page + 1 })}`} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
