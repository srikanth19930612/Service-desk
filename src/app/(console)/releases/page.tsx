import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { FilterPanel, ListScreen, Paging, toolButton, ViewSelector } from "@/components/screens";
import { Badge, ButtonLink, Table, Td } from "@/components/ui";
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
    <ListScreen
      selector={
        <ViewSelector
          title={VIEWS[view]}
          count={`${total} release${total === 1 ? "" : "s"}`}
          label="Release views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).filter((v) => v !== "trash" || deleteScope).map((v) => ({ key: v, label: VIEWS[v], href: `/releases?view=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))}
        />
      }
      right={can(user, "releases", "create") ? <ButtonLink href="/releases/new">New release</ButtonLink> : null}
      toolbar={
        <FilterPanel active={Boolean(q)}>
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <input name="q" defaultValue={q} placeholder="Search by title or number" aria-label="Search releases" className="h-[30px] w-80 rounded border border-sd-input px-3 text-[13px]" />
            <button className={toolButton}>Search</button>
          </form>
        </FilterPanel>
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/releases?view=${view}${q ? `&q=${encodeURIComponent(q)}` : ""}&page=${n}`} />}
    >
      <Table flush head={["ID", "Title", "Stage / status", "Changes", "Scheduled", "Release manager"]} empty="No releases here.">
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
    </ListScreen>
  );
}
