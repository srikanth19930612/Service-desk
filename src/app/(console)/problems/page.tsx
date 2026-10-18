import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { RecordBoard } from "@/components/record-board";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { problemWhereFor } from "@/lib/problems/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { moveProblemAction } from "./actions";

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
  const board = sp.layout === "board" && sp.view !== "trash";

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
    const p = new URLSearchParams({ view, ...(q ? { q } : {}), ...(board ? { layout: "board" } : {}) });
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
              href={`/problems${qs({ view: v, page: 1 })}`}
              className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {VIEWS[v]}
            </Link>
          ))}
      </nav>
      <form className="mb-4 flex gap-2">
        <input type="hidden" name="view" value={view} />
        {board ? <input type="hidden" name="layout" value="board" /> : null}
        <input name="q" defaultValue={q} placeholder="Search by title or number" aria-label="Search problems" className="w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <p className="mb-2 text-sm text-slate-500">
        {total} problem{total === 1 ? "" : "s"}
      </p>
      <nav aria-label="Layout" className="mb-3 inline-flex overflow-hidden rounded-md border border-slate-300 bg-white text-sm">
        <Link href={`/problems${qs({ layout: "list", page: 1 })}`} aria-current={!board ? "page" : undefined} className={`px-3 py-1.5 ${!board ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
          List
        </Link>
        <Link href={`/problems${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} className={`border-l border-slate-300 px-3 py-1.5 ${board ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
          Board
        </Link>
      </nav>
      {board ? (
        <RecordBoard
          label="Problems by status"
          columns={await problemColumns(where, settings.problemPrefix, () => `/problems${qs({ layout: "list", page: 1 })}`)}
          move={can(user, "problems", "edit") ? { action: (id) => moveProblemAction.bind(null, id), options: PROBLEM_STATUSES.map((s) => ({ value: s, label: PROBLEM_STATUS_LABEL[s].label })) } : undefined}
        />
      ) : (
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
      )}
      {!board && total > PAGE_SIZE ? (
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

const PER_COLUMN = 25;

/** Board columns: every status, with the problems in it (closed ones only when they hold any). */
async function problemColumns(where: Prisma.ProblemWhereInput, prefix: string, more: (status: string) => string) {
  const counts = await db.problem.groupBy({ by: ["status"], where, _count: { _all: true } });
  const countOf = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const shown = PROBLEM_STATUSES.filter((s) => !DONE.includes(s as (typeof DONE)[number]) || countOf(s) > 0);
  return Promise.all(
    shown.map(async (s) => {
      const rows = await db.problem.findMany({
        where: { AND: [where, { status: s }] },
        orderBy: { createdAt: "desc" },
        take: PER_COLUMN,
        include: { priority: { select: { name: true, color: true } }, technician: { select: { name: true } } },
      });
      return {
        key: s,
        label: PROBLEM_STATUS_LABEL[s].label,
        count: countOf(s),
        moreHref: more(s),
        cards: rows.map((p) => ({
          id: p.id,
          ref: `${prefix}${p.number}`,
          title: p.title,
          href: `/problems/${p.number}`,
          meta: [p.technician?.name ?? "Unassigned", p.knownError ? "Known error" : ""].filter(Boolean).join(" · "),
          color: p.priority?.color,
          colorLabel: p.priority ? `Priority: ${p.priority.name}` : undefined,
        })),
      };
    }),
  );
}
