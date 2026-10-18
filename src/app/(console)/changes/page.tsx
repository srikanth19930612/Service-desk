import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { RecordBoard } from "@/components/record-board";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { CHANGE_STAGE_LABEL, CHANGE_STAGES } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const VIEWS = {
  open: "Open",
  mine: "My changes",
  cab: "Waiting for CAB",
  upcoming: "Scheduled",
  closed: "Closed",
  all: "All",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;

export default async function ChangesPage({ searchParams }: PageProps<"/changes">) {
  const user = await requireUser();
  const scope = changeWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const now = new Date();
  const board = sp.layout === "board" && sp.view !== "trash";

  const mine: Prisma.ChangeWhereInput = {
    OR: [{ ownerId: user.id }, { managerId: user.id }, { implementerId: user.id }, { reviewerId: user.id }, { uatOwnerId: user.id }, { requesterId: user.id }],
  };
  const byView: Record<View, Prisma.ChangeWhereInput> = {
    open: { completedAt: null },
    mine: { AND: [mine, { completedAt: null }] },
    cab: { cabStatus: "PENDING", completedAt: null },
    upcoming: { completedAt: null, scheduledEnd: { gte: now } },
    closed: { completedAt: { not: null } },
    all: {},
    trash: {},
  };
  const deleteScope = changeWhereFor(user, "delete");
  const base: Prisma.ChangeWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = q.match(/(\d+)\s*$/)?.[1];
  const search: Prisma.ChangeWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: Number(num) }] : [])] } : {};
  const where: Prisma.ChangeWhereInput = { AND: [base, byView[view], search] };
  const [rows, total, settings] = await Promise.all([
    db.change.findMany({
      where,
      orderBy: view === "upcoming" ? { scheduledStart: "asc" } : { createdAt: "desc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        changeType: { select: { name: true, color: true } },
        status: { select: { name: true, color: true } },
        risk: { select: { name: true, color: true } },
        owner: { select: { name: true } },
      },
    }),
    db.change.count({ where }),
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
        title="Changes"
        description="Planned changes to services and infrastructure, from request to review."
        actions={
          <>
            <ButtonLink href="/changes/calendar" variant="secondary">
              Calendar
            </ButtonLink>
            {can(user, "changes", "create") ? <ButtonLink href="/changes/new">New change</ButtonLink> : null}
          </>
        }
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Change views">
        {(Object.keys(VIEWS) as View[])
          .filter((v) => v !== "trash" || deleteScope)
          .map((v) => (
            <Link
              key={v}
              href={`/changes${qs({ view: v, page: 1 })}`}
              className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {VIEWS[v]}
            </Link>
          ))}
      </nav>
      <form className="mb-4 flex gap-2">
        <input type="hidden" name="view" value={view} />
        {board ? <input type="hidden" name="layout" value="board" /> : null}
        <input name="q" defaultValue={q} placeholder="Search by title or number" aria-label="Search changes" className="w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <p className="mb-2 text-sm text-slate-500">
        {total} change{total === 1 ? "" : "s"}
      </p>
      <nav aria-label="Layout" className="mb-3 inline-flex overflow-hidden rounded-md border border-slate-300 bg-white text-sm">
        <Link href={`/changes${qs({ layout: "list", page: 1 })}`} aria-current={!board ? "page" : undefined} className={`px-3 py-1.5 ${!board ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
          List
        </Link>
        <Link href={`/changes${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} className={`border-l border-slate-300 px-3 py-1.5 ${board ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
          Board
        </Link>
      </nav>
      {board ? (
        <>
          <p className="mb-2 text-xs text-slate-500">Changes move between stages from their own page, where each stage&apos;s tasks and approvals are checked.</p>
          <RecordBoard label="Changes by stage" columns={await changeColumns(where, settings.changePrefix, `/changes${qs({ layout: "list", page: 1 })}`)} />
        </>
      ) : (
      <Table head={["ID", "Title", "Type", "Stage / status", "Risk", "Scheduled", "Owner"]} empty="No changes here.">
        {rows.map((c) => (
          <tr key={c.id}>
            <Td className="whitespace-nowrap text-slate-500">
              {settings.changePrefix}
              {c.number}
            </Td>
            <Td>
              <Link href={`/changes/${c.number}`} className="font-medium text-indigo-700 hover:underline">
                {c.title}
              </Link>
            </Td>
            <Td>{c.changeType ? <Badge color={c.changeType.color}>{c.changeType.name}</Badge> : "—"}</Td>
            <Td>
              <div className="text-xs text-slate-500">{CHANGE_STAGE_LABEL[c.stage] ?? c.stage}</div>
              <Badge color={c.status.color}>{c.status.name}</Badge>
            </Td>
            <Td>{c.risk ? <Badge color={c.risk.color}>{c.risk.name}</Badge> : "—"}</Td>
            <Td className="whitespace-nowrap text-xs">{c.scheduledStart ? formatDateTime(c.scheduledStart) : "—"}</Td>
            <Td>{c.owner?.name ?? "—"}</Td>
          </tr>
        ))}
      </Table>
      )}
      {!board && total > PAGE_SIZE ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? <Link href={`/changes${qs({ page: page - 1 })}`} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {page} of {Math.ceil(total / PAGE_SIZE)}
          </span>
          {page * PAGE_SIZE < total ? <Link href={`/changes${qs({ page: page + 1 })}`} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}

const PER_COLUMN = 25;

/** Board columns: one per stage, with the changes in it. */
async function changeColumns(where: Prisma.ChangeWhereInput, prefix: string, listHref: string) {
  const counts = await db.change.groupBy({ by: ["stage"], where, _count: { _all: true } });
  const countOf = (s: string) => counts.find((c) => c.stage === s)?._count._all ?? 0;
  return Promise.all(
    CHANGE_STAGES.filter((s) => s.key !== "close" || countOf(s.key) > 0).map(async (s) => {
      const rows = await db.change.findMany({
        where: { AND: [where, { stage: s.key }] },
        orderBy: { createdAt: "desc" },
        take: PER_COLUMN,
        include: { status: { select: { name: true } }, risk: { select: { name: true, color: true } }, owner: { select: { name: true } } },
      });
      return {
        key: s.key,
        label: s.label,
        count: countOf(s.key),
        moreHref: listHref,
        cards: rows.map((c) => ({
          id: c.id,
          ref: `${prefix}${c.number}`,
          title: c.title,
          href: `/changes/${c.number}`,
          meta: [c.status.name, c.owner?.name, c.scheduledStart ? `starts ${formatDateTime(c.scheduledStart)}` : ""].filter(Boolean).join(" · "),
          color: c.risk?.color,
          colorLabel: c.risk ? `Risk: ${c.risk.name}` : undefined,
        })),
      };
    }),
  );
}
