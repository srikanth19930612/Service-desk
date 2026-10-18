import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { RecordBoard } from "@/components/record-board";
import { List, SquareKanban } from "lucide-react";
import { FilterPanel, ListScreen, Paging, toolButton, ViewSelector } from "@/components/screens";
import { Badge, ButtonLink, Table, Td } from "@/components/ui";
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
    <ListScreen
      selector={
        <ViewSelector
          title={VIEWS[view]}
          count={`${total} change${total === 1 ? "" : "s"}`}
          label="Change views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).filter((v) => v !== "trash" || deleteScope).map((v) => ({ key: v, label: VIEWS[v], href: `/changes${qs({ view: v, page: 1 })}` }))}
        />
      }
      right={
        <>
        <nav aria-label="Layout" className="inline-flex h-[30px] overflow-hidden rounded border border-sd-input bg-white text-[13px]">
          <Link href={`/changes${qs({ layout: "list", page: 1 })}`} aria-current={!board ? "page" : undefined} title="List view" className={`flex items-center gap-1 px-2.5 ${!board ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only sm:not-sr-only">List</span>
          </Link>
          <Link href={`/changes${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} title="Board view" className={`flex items-center gap-1 border-l border-sd-input px-2.5 ${board ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
            <SquareKanban className="h-4 w-4" aria-hidden />
            <span className="sr-only sm:not-sr-only">Board</span>
          </Link>
        </nav>
          <ButtonLink href="/changes/calendar" variant="secondary">
            Calendar
          </ButtonLink>
          {can(user, "changes", "create") ? <ButtonLink href="/changes/new">New change</ButtonLink> : null}
        </>
      }
      toolbar={
        <FilterPanel active={Boolean(q)}>
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            {board ? <input type="hidden" name="layout" value="board" /> : null}
            <input name="q" defaultValue={q} placeholder="Search by title or number" aria-label="Search changes" className="h-[30px] w-80 rounded border border-sd-input px-3 text-[13px]" />
            <button className={toolButton}>Search</button>
          </form>
        </FilterPanel>
      }
      paging={!board ? <Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/changes${qs({ page: n })}`} /> : null}
    >
      {board ? (
        <div className="p-4 md:p-6">
          <p className="mb-2 text-xs text-slate-500">Changes move between stages from their own page, where each stage&apos;s tasks and approvals are checked.</p>
          <RecordBoard label="Changes by stage" columns={await changeColumns(where, settings.changePrefix, `/changes${qs({ layout: "list", page: 1 })}`)} />
        </div>
      ) : (
      <Table flush head={["ID", "Title", "Type", "Stage / status", "Risk", "Scheduled", "Owner"]} empty="No changes here.">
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
    </ListScreen>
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
