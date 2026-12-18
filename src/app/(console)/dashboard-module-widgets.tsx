// Phase 367: the Problems, Changes, Assets and Projects dashboards' widgets. Each counts only what
// the person may see (the module's view scope), narrowed by the dashboard's site (and group, where
// the module has one), and every bar, slice and counter opens the list with exactly those records.
import Link from "next/link";
import { AlarmClock, Archive, Boxes, CalendarClock, CircleCheck, CirclePause, CircleX, Clock as ClockIcon, FolderKanban, Gavel, Inbox, Laptop, Package, Repeat, ThumbsDown, ThumbsUp, Wrench } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { cx } from "@/components/ui";
import { assetFilterWhere, assetListHref, type AssetListParams } from "@/lib/assets/list-filter";
import { CHANGE_STAGES } from "@/lib/changes/stages";
import { type WidgetKey } from "@/lib/dashboard-layout";
import {
  COMPLETED_PROBLEM,
  conditionsWhere,
  countWhere,
  cvHref,
  dayFrom,
  filterConditions,
  OPEN_CHANGE,
  OPEN_PROBLEM,
  projectStatusIds,
  slicesBy,
  type DashFilter,
  type Slice,
} from "@/lib/dashboard-modules";
import { db } from "@/lib/db";
import { PROBLEM_STATUS_LABEL, PROBLEM_STATUSES } from "@/lib/problems/labels";
import { projectActualFigures } from "@/lib/projects/sort";
import { loggedTime } from "@/lib/projects/sort-ids";
import type { Clock, Condition } from "@/lib/record-criteria";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import type { ChartKind } from "@/lib/dashboards/look";
import { Chart, Frame, type FrameTarget, Tile } from "./dashboard-charts";
import { MoreWidget } from "./dashboard-more-widgets";

/** What the module widgets need: the scopes the person may view, the filter and the clock. */
export type ModuleCtx = {
  /** The dashboard the widgets sit on (their menus link there): the built-in one, or a custom one (Phase 374). */
  dashboard: FrameTarget;
  filter: DashFilter;
  clock: Clock;
  problems: Prisma.ProblemWhereInput | null;
  changes: Prisma.ChangeWhereInput | null;
  assets: Prisma.AssetWhereInput | null;
  projects: Prisma.ProjectWhereInput | null;
  /** Phase 373 */
  releases: Prisma.ReleaseWhereInput | null;
  purchases: Prisma.PurchaseOrderWhereInput | null;
  contracts: Prisma.ContractWhereInput | null;
  cmdb: Prisma.CiWhereInput | null;
  /** Software has no scope of its own: {} when the person may view assets. */
  software: Record<string, never> | null;
  /** Phase 378: the chart a custom dashboard chose for a widget that counts by category. */
  chart?: ChartKind;
};

/** Renders one of the module dashboards' widgets (nothing for a widget whose module the person cannot see). */
export function ModuleWidget({ k, ctx }: { k: WidgetKey; ctx: ModuleCtx }) {
  switch (k) {
    case "prb-overview":
      return <ProblemOverview ctx={ctx} />;
    case "prb-by-category":
      return <ProblemsBy ctx={ctx} field="categoryId" title="Open problems by category" />;
    case "prb-by-impact":
      return <ProblemsBy ctx={ctx} field="impactId" title="Open problems by impact" />;
    case "prb-by-urgency":
      return <ProblemsBy ctx={ctx} field="urgencyId" title="Open problems by urgency" />;
    case "prb-by-priority":
      return <ProblemsBy ctx={ctx} field="priorityId" title="Open problems by priority" />;
    case "prb-by-technician":
      return <ProblemsBy ctx={ctx} field="technicianId" title="Open problems by technician" />;
    case "prb-no-update":
      return <ProblemsWithoutUpdate ctx={ctx} />;
    case "prb-by-closure":
      return <ProblemsByClosure ctx={ctx} />;
    case "chg-overview":
      return <ChangeOverview ctx={ctx} />;
    case "chg-by-impact":
      return <ChangesBy ctx={ctx} field="impactId" title="Open changes by impact" />;
    case "chg-by-priority":
      return <ChangesBy ctx={ctx} field="priorityId" title="Open changes by priority" />;
    case "chg-by-category":
      return <ChangesBy ctx={ctx} field="categoryId" title="Open changes by category" />;
    case "chg-by-type":
      return <ChangesBy ctx={ctx} field="changeTypeId" title="Open changes by type" />;
    case "chg-by-stage":
      return <ChangesBy ctx={ctx} field="stage" title="Open changes by stage" />;
    case "chg-approval-by-type":
      return <ChangeApprovalByType ctx={ctx} />;
    case "chg-upcoming":
      return <ChangesUpcoming ctx={ctx} />;
    case "ast-overview":
      return <AssetOverview ctx={ctx} />;
    case "ast-by-site":
      return <AssetsBySite ctx={ctx} />;
    case "ast-by-state":
      return <AssetsByState ctx={ctx} />;
    case "ast-by-type":
      return <AssetsByType ctx={ctx} />;
    case "ast-warranty":
      return <AssetsWarranty ctx={ctx} />;
    case "prj-overview":
      return <ProjectOverview ctx={ctx} />;
    case "prj-by-type":
      return <ProjectsBy ctx={ctx} field="typeId" title="Pending projects by type" />;
    case "prj-by-priority":
      return <ProjectsBy ctx={ctx} field="priorityId" title="Pending projects by priority" />;
    case "prj-by-status":
      return <ProjectsByStatus ctx={ctx} />;
    case "prj-over-estimate":
      return <ProjectsOverEstimate ctx={ctx} />;
    default:
      // Phase 373: Releases, Purchases, Contracts, CMDB and Software.
      return <MoreWidget k={k} ctx={ctx} />;
  }
}

export const empty = (text: string) => <p className="text-[0.8125rem] text-sd-muted">{text}</p>;

/** Bars for a list of slices, each opening its records. */
export function SliceBars({ label, slices, emptyText = "Nothing to show.", as }: { label: string; slices: Slice[]; emptyText?: string; as?: ChartKind }) {
  if (!slices.length) return empty(emptyText);
  const byKey = new Map(slices.map((s) => [s.key, s.href]));
  return <Chart as={as} fallback="bars" label={label} rows={slices} href={(k) => byKey.get(k)!} />;
}

/** A donut for a list of slices, each slice and legend entry opening its records. */
export function SliceDonut({ label, slices, emptyText = "Nothing to show.", as }: { label: string; slices: Slice[]; emptyText?: string; as?: ChartKind }) {
  if (!slices.length) return empty(emptyText);
  const byKey = new Map(slices.map((s) => [s.key, s.href]));
  return <Chart as={as} fallback="donut" label={label} rows={slices} href={(k) => byKey.get(k)!} />;
}

/** Counters in a row: each a tile opening its list. */
export function TileRow({ tiles }: { tiles: { label: string; value: number; href: string; from: string; to: string; Icon: typeof Inbox }[] }) {
  return (
    <div className={cx("grid grid-cols-2 gap-3 @md:grid-cols-3", tiles.length > 5 ? "@3xl:grid-cols-6" : "@3xl:grid-cols-5")}>
      {tiles.map((t) => (
        <Tile key={t.label} {...t} />
      ))}
    </div>
  );
}

export const noAccess = (ctx: ModuleCtx, title: string) => (
  <Frame title={title} dashboard={ctx.dashboard}>
    {empty("You do not have access to these records.")}
  </Frame>
);

// Fixed hues (not the accent), as the Helpdesk counters: white text keeps 4.5:1 on every stop.
export const HUES = {
  blue: { from: "oklch(52% 0.2 262)", to: "oklch(62% 0.17 255)" },
  red: { from: "oklch(52% 0.21 25)", to: "oklch(60% 0.19 32)" },
  amber: { from: "oklch(54% 0.16 50)", to: "oklch(60% 0.15 60)" },
  violet: { from: "oklch(48% 0.24 285)", to: "oklch(57% 0.22 295)" },
  slate: { from: "oklch(45% 0.05 292)", to: "oklch(53% 0.05 292)" },
  green: { from: "oklch(48% 0.13 160)", to: "oklch(55% 0.13 165)" },
  pink: { from: "oklch(50% 0.2 350)", to: "oklch(57% 0.19 0)" },
};

// ---------------------------------------------------------------- Problems

async function lookups(field: string): Promise<{ id: string; name: string }[]> {
  const sel = { select: { id: true, name: true } } as const;
  switch (field) {
    case "categoryId":
      return db.category.findMany({ orderBy: { name: "asc" }, ...sel });
    case "impactId":
      return db.impact.findMany({ orderBy: { name: "asc" }, ...sel });
    case "urgencyId":
      return db.urgency.findMany({ orderBy: { name: "asc" }, ...sel });
    case "priorityId":
      return db.priority.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...sel });
    case "technicianId":
      return db.user.findMany({ where: { userType: "TECHNICIAN" }, orderBy: { name: "asc" }, ...sel });
    case "changeTypeId":
      return db.changeType.findMany({ orderBy: { name: "asc" }, ...sel });
    case "typeId":
      return db.projectType.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...sel });
    case "closureCodeId":
      return db.problemClosureCode.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...sel });
    case "stage":
      return CHANGE_STAGES.map((s) => ({ id: s.key, name: s.label }));
    default:
      return [];
  }
}

async function ProblemOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Problems overview";
  if (!ctx.problems) return noAccess(ctx, title);
  const scope = ctx.problems;
  const f = filterConditions("problems", ctx.filter);
  const hue = [HUES.blue, HUES.violet, HUES.amber, HUES.green, HUES.slate, HUES.red];
  const icons = [Inbox, Wrench, CirclePause, CircleCheck, Archive, CircleX];
  const unassigned: Condition[] = [...f, OPEN_PROBLEM, { field: "technicianId", operator: "isEmpty" }];
  const counts = await Promise.all([...PROBLEM_STATUSES.map((s) => countWhere("problems", scope, [...f, { field: "status", operator: "is", value: s }], ctx.clock)), countWhere("problems", scope, unassigned, ctx.clock)]);
  const tiles = PROBLEM_STATUSES.map((s, i) => ({ label: PROBLEM_STATUS_LABEL[s].label, value: counts[i], href: cvHref("problems", [...f, { field: "status", operator: "is", value: s }]), ...hue[i], Icon: icons[i] }));
  tiles.push({ label: "Unassigned and open", value: counts[PROBLEM_STATUSES.length], href: cvHref("problems", unassigned), ...HUES.pink, Icon: Inbox });
  return (
    <div className="grid grid-cols-2 gap-3 @xl:grid-cols-4 @3xl:grid-cols-7" aria-label={title} role="group">
      {tiles.map((t) => (
        <Tile key={t.label} {...t} />
      ))}
    </div>
  );
}

async function ProblemsBy({ ctx, field, title }: { ctx: ModuleCtx; field: string; title: string }) {
  if (!ctx.problems) return noAccess(ctx, title);
  const base = [...filterConditions("problems", ctx.filter), OPEN_PROBLEM];
  const slices = await slicesBy("problems", ctx.problems, base, field, await lookups(field), ctx.clock, field === "technicianId" ? "Unassigned" : "Not set");
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {field === "technicianId" ? <SliceBars as={ctx.chart} label={title} slices={slices} emptyText="No open problems." /> : <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No open problems." />}
    </Frame>
  );
}

async function ProblemsWithoutUpdate({ ctx }: { ctx: ModuleCtx }) {
  const title = "Problems without update";
  if (!ctx.problems) return noAccess(ctx, title);
  // Not updated since the start of the day a week ago, as the list's "Updated date before" reads it.
  const since = dayFrom(ctx.clock, -7);
  const conditions: Condition[] = [...filterConditions("problems", ctx.filter), OPEN_PROBLEM, { field: "updatedAt", operator: "lt", value: since }];
  const href = cvHref("problems", conditions);
  const where = { AND: [ctx.problems, conditionsWhere("problems", conditions, ctx.clock)] } as Prisma.ProblemWhereInput;
  const [rows, total, itsm] = await Promise.all([db.problem.findMany({ where, orderBy: { updatedAt: "asc" }, take: 8, select: { number: true, title: true, updatedAt: true } }), db.problem.count({ where }), getSetting("itsm")]);
  return (
    <Frame
      title={title}
      dashboard={ctx.dashboard}
      action={
        <Link href={href} className="text-sm text-indigo-700 hover:underline" aria-label={`All ${total} problems without update`}>
          All ({total})
        </Link>
      }
    >
      <p className="mb-2 text-xs text-sd-muted">Open problems not updated in the last 7 days.</p>
      {rows.length === 0 ? empty("Every open problem was updated this week.") : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((p) => (
          <li key={p.number} className="flex justify-between gap-3 py-1.5">
            <Link href={`/problems/${p.number}`} className="min-w-0 truncate text-indigo-700 hover:underline">
              <span className="text-slate-500">{itsm.problemPrefix}{p.number}</span> {p.title}
            </Link>
            <span className="shrink-0 text-xs text-slate-500">{formatDateTime(p.updatedAt)}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

async function ProblemsByClosure({ ctx }: { ctx: ModuleCtx }) {
  const title = "Closed problems by closure code";
  if (!ctx.problems) return noAccess(ctx, title);
  const base = [...filterConditions("problems", ctx.filter), COMPLETED_PROBLEM];
  const slices = await slicesBy("problems", ctx.problems, base, "closureCodeId", await lookups("closureCodeId"), ctx.clock);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No closed problems." />
    </Frame>
  );
}

// ---------------------------------------------------------------- Changes

async function ChangeOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Changes overview";
  if (!ctx.changes) return noAccess(ctx, title);
  const scope = ctx.changes;
  const f = [...filterConditions("changes", ctx.filter), OPEN_CHANGE];
  const sets: { label: string; conditions: Condition[]; hue: (typeof HUES)["blue"]; Icon: typeof Inbox }[] = [
    { label: "Open", conditions: f, hue: HUES.blue, Icon: Repeat },
    { label: "Waiting for CAB", conditions: [...f, { field: "cabStatus", operator: "is", value: "PENDING" }], hue: HUES.amber, Icon: Gavel },
    { label: "Approved", conditions: [...f, { field: "approval", operator: "is", value: "approved" }], hue: HUES.green, Icon: ThumbsUp },
    { label: "Not approved", conditions: [...f, { field: "approval", operator: "is", value: "notApproved" }], hue: HUES.red, Icon: ThumbsDown },
    { label: "Starting in the next 7 days", conditions: [...f, { field: "scheduledStart", operator: "between", value: [dayFrom(ctx.clock, 0), dayFrom(ctx.clock, 6)] }], hue: HUES.violet, Icon: CalendarClock },
  ];
  const counts = await Promise.all(sets.map((s) => countWhere("changes", scope, s.conditions, ctx.clock)));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: cvHref("changes", s.conditions), ...s.hue, Icon: s.Icon }))} />
    </div>
  );
}

async function ChangesBy({ ctx, field, title }: { ctx: ModuleCtx; field: string; title: string }) {
  if (!ctx.changes) return noAccess(ctx, title);
  const base = [...filterConditions("changes", ctx.filter), OPEN_CHANGE];
  const slices = await slicesBy("changes", ctx.changes, base, field, await lookups(field), ctx.clock);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {field === "stage" ? <SliceBars as={ctx.chart} label={title} slices={slices} emptyText="No open changes." /> : <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No open changes." />}
    </Frame>
  );
}

async function ChangeApprovalByType({ ctx }: { ctx: ModuleCtx }) {
  const title = "Approved and not approved changes by type";
  if (!ctx.changes) return noAccess(ctx, title);
  const scope = ctx.changes;
  const base = [...filterConditions("changes", ctx.filter), OPEN_CHANGE];
  const types = await lookups("changeTypeId");
  const [approved, notApproved] = await Promise.all(
    (["approved", "notApproved"] as const).map((a) => slicesBy("changes", scope, [...base, { field: "approval", operator: "is", value: a }], "changeTypeId", types, ctx.clock)),
  );
  const keys = [...types.map((t) => ({ key: t.id, label: t.name })), { key: "none", label: "Not set" }].filter((t) => approved.some((s) => s.key === t.key) || notApproved.some((s) => s.key === t.key));
  const cell = (list: Slice[], key: string, label: string) => {
    const s = list.find((x) => x.key === key);
    return s ? (
      <Link href={s.href} aria-label={`${label}: ${s.value}`} className="tabular-nums text-indigo-700 hover:underline">
        {s.value}
      </Link>
    ) : (
      <span className="tabular-nums text-sd-muted">0</span>
    );
  };
  const th = "sticky top-0 h-8 bg-white px-2 text-xs font-medium text-sd-muted";
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {keys.length === 0 ? (
        empty("No open changes.")
      ) : (
        <table className="w-full text-[0.8125rem]">
          <thead>
            <tr>
              <th className={cx(th, "text-left")}>Change type</th>
              <th className={cx(th, "w-24 text-center")}>Approved</th>
              <th className={cx(th, "w-24 text-center")}>Not approved</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sd-border">
            {keys.map((t) => (
              <tr key={t.key}>
                <td className="px-2 py-1.5">{t.label}</td>
                <td className="px-2 py-1.5 text-center">{cell(approved, t.key, `${t.label}, approved`)}</td>
                <td className="px-2 py-1.5 text-center">{cell(notApproved, t.key, `${t.label}, not approved`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Frame>
  );
}

async function ChangesUpcoming({ ctx }: { ctx: ModuleCtx }) {
  const title = "Changes scheduled in the next 7 days";
  if (!ctx.changes) return noAccess(ctx, title);
  const conditions: Condition[] = [...filterConditions("changes", ctx.filter), OPEN_CHANGE, { field: "scheduledStart", operator: "between", value: [dayFrom(ctx.clock, 0), dayFrom(ctx.clock, 6)] }];
  const where = { AND: [ctx.changes, conditionsWhere("changes", conditions, ctx.clock)] } as Prisma.ChangeWhereInput;
  const [rows, total, itsm] = await Promise.all([db.change.findMany({ where, orderBy: { scheduledStart: "asc" }, take: 8, select: { number: true, title: true, scheduledStart: true } }), db.change.count({ where }), getSetting("itsm")]);
  return (
    <Frame
      title={title}
      dashboard={ctx.dashboard}
      action={
        <Link href={cvHref("changes", conditions)} className="text-sm text-indigo-700 hover:underline" aria-label={`All ${total} changes scheduled in the next 7 days`}>
          All ({total})
        </Link>
      }
    >
      {rows.length === 0 ? empty("Nothing scheduled this week.") : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((c) => (
          <li key={c.number} className="flex justify-between gap-3 py-1.5">
            <Link href={`/changes/${c.number}`} className="min-w-0 truncate text-indigo-700 hover:underline">
              <span className="text-slate-500">{itsm.changePrefix}{c.number}</span> {c.title}
            </Link>
            <span className="shrink-0 text-xs text-slate-500">{formatDateTime(c.scheduledStart)}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

// ---------------------------------------------------------------- Assets

/** The asset list's filters for the dashboard: its site, plus the widget's own. */
const assetParams = (ctx: ModuleCtx, p: Partial<AssetListParams>): AssetListParams => ({ view: "all", type: "", kind: null, site: ctx.filter.site, state: "", ...p });
const assetWhere = (ctx: ModuleCtx, p: AssetListParams): Prisma.AssetWhereInput => ({ AND: [ctx.assets!, assetFilterWhere(p, ctx.clock.now)] });

async function AssetOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Assets overview";
  if (!ctx.assets) return noAccess(ctx, title);
  const sets: { label: string; p: Partial<AssetListParams>; hue: (typeof HUES)["blue"]; Icon: typeof Inbox }[] = [
    { label: "Total assets", p: {}, hue: HUES.blue, Icon: Boxes },
    { label: "IT assets", p: { kind: "IT" }, hue: HUES.violet, Icon: Laptop },
    { label: "Non-IT assets", p: { kind: "NON_IT" }, hue: HUES.slate, Icon: Package },
    { label: "In use", p: { view: "in_use" }, hue: HUES.green, Icon: CircleCheck },
    { label: "In store", p: { view: "in_store" }, hue: HUES.amber, Icon: Archive },
    { label: "On loan", p: { view: "loans" }, hue: HUES.pink, Icon: ClockIcon },
  ];
  const counts = await Promise.all(sets.map((s) => db.asset.count({ where: assetWhere(ctx, assetParams(ctx, s.p)) })));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: assetListHref(assetParams(ctx, s.p)), ...s.hue, Icon: s.Icon }))} />
    </div>
  );
}

async function AssetsBySite({ ctx }: { ctx: ModuleCtx }) {
  const title = "Assets by site";
  if (!ctx.assets) return noAccess(ctx, title);
  const [counts, sites] = await Promise.all([
    db.asset.groupBy({ by: ["siteId"], where: assetWhere(ctx, assetParams(ctx, {})), _count: { _all: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const rows = [...sites.map((s) => ({ key: s.id, label: s.name })), { key: "none", label: "No site" }]
    .map((s) => ({ ...s, value: counts.find((c) => (c.siteId ?? "none") === s.key)?._count._all ?? 0 }))
    .filter((r) => r.value);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {rows.length ? <Chart as={ctx.chart} fallback="bars" label={title} rows={rows} href={(k) => assetListHref(assetParams(ctx, { site: k }))} /> : empty("No assets.")}
    </Frame>
  );
}

async function AssetsByState({ ctx }: { ctx: ModuleCtx }) {
  const title = "Assets by state";
  if (!ctx.assets) return noAccess(ctx, title);
  const [counts, states] = await Promise.all([
    db.asset.groupBy({ by: ["stateId"], where: assetWhere(ctx, assetParams(ctx, {})), _count: { _all: true } }),
    db.assetState.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const rows = states.map((s) => ({ key: s.id, label: s.name, value: counts.find((c) => c.stateId === s.id)?._count._all ?? 0 })).filter((r) => r.value);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {rows.length ? <Chart as={ctx.chart} fallback="donut" label={title} rows={rows} href={(k) => assetListHref(assetParams(ctx, { state: k }))} /> : empty("No assets.")}
    </Frame>
  );
}

async function AssetsByType({ ctx }: { ctx: ModuleCtx }) {
  const title = "Assets by product type";
  if (!ctx.assets) return noAccess(ctx, title);
  const [byProduct, types] = await Promise.all([
    db.asset.groupBy({ by: ["productId"], where: assetWhere(ctx, assetParams(ctx, {})), _count: { _all: true } }),
    db.productType.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const products = await db.product.findMany({ where: { id: { in: byProduct.map((b) => b.productId) } }, select: { id: true, productTypeId: true } });
  const typeOf = new Map(products.map((p) => [p.id, p.productTypeId]));
  const perType = new Map<string, number>();
  for (const b of byProduct) {
    const t = typeOf.get(b.productId);
    if (t) perType.set(t, (perType.get(t) ?? 0) + b._count._all);
  }
  const rows = types.map((t) => ({ key: t.id, label: t.name, value: perType.get(t.id) ?? 0 })).filter((r) => r.value);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {rows.length ? <Chart as={ctx.chart} fallback="bars" label={title} rows={rows} href={(k) => assetListHref(assetParams(ctx, { type: k }))} /> : empty("No assets.")}
    </Frame>
  );
}

async function AssetsWarranty({ ctx }: { ctx: ModuleCtx }) {
  const title = "Warranty ending in 60 days";
  if (!ctx.assets) return noAccess(ctx, title);
  const p = assetParams(ctx, { view: "warranty" });
  const where = assetWhere(ctx, p);
  const [rows, total] = await Promise.all([db.asset.findMany({ where, orderBy: { warrantyExpiry: "asc" }, take: 8, select: { id: true, tag: true, name: true, warrantyExpiry: true } }), db.asset.count({ where })]);
  return (
    <Frame
      title={title}
      dashboard={ctx.dashboard}
      action={
        <Link href={assetListHref(p)} className="text-sm text-indigo-700 hover:underline" aria-label={`All ${total} assets whose warranty ends in 60 days`}>
          All ({total})
        </Link>
      }
    >
      {rows.length === 0 ? empty("No warranty ends in the next 60 days.") : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((a) => (
          <li key={a.id} className="flex justify-between gap-3 py-1.5">
            <Link href={`/assets/${a.id}`} className="min-w-0 truncate text-indigo-700 hover:underline">
              <span className="text-slate-500">{a.tag}</span> {a.name}
            </Link>
            <span className="shrink-0 text-xs text-slate-500">{formatDateTime(a.warrantyExpiry)}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

// ---------------------------------------------------------------- Projects

async function ProjectOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Projects overview";
  if (!ctx.projects) return noAccess(ctx, title);
  const scope = ctx.projects;
  const f = filterConditions("projects", ctx.filter);
  const ids = await projectStatusIds();
  const status = (value: string[] | string | null): Condition[] => (value && value.length ? [{ field: "statusId", operator: "is", value }] : [{ field: "statusId", operator: "is", value: "-" }]);
  const sets: { label: string; conditions: Condition[]; hue: (typeof HUES)["blue"]; Icon: typeof Inbox }[] = [
    { label: "Pending", conditions: [...f, ...status(ids.pending)], hue: HUES.blue, Icon: FolderKanban },
    { label: "Open", conditions: [...f, ...status(ids.bySystemKey("open"))], hue: HUES.violet, Icon: Inbox },
    { label: "On hold", conditions: [...f, ...status(ids.bySystemKey("on_hold"))], hue: HUES.slate, Icon: CirclePause },
    { label: "Past their end date", conditions: [...f, ...status(ids.pending), { field: "endDate", operator: "lt", value: dayFrom(ctx.clock, 0) }], hue: HUES.red, Icon: AlarmClock },
    { label: "Completed", conditions: [...f, ...status(ids.completed)], hue: HUES.green, Icon: CircleCheck },
  ];
  const counts = await Promise.all(sets.map((s) => countWhere("projects", scope, s.conditions, ctx.clock)));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: cvHref("projects", s.conditions), ...s.hue, Icon: s.Icon }))} />
    </div>
  );
}

async function ProjectsBy({ ctx, field, title }: { ctx: ModuleCtx; field: string; title: string }) {
  if (!ctx.projects) return noAccess(ctx, title);
  const ids = await projectStatusIds();
  const base: Condition[] = [...filterConditions("projects", ctx.filter), { field: "statusId", operator: "is", value: ids.pending.length ? ids.pending : "-" }];
  const slices = await slicesBy("projects", ctx.projects, base, field, await lookups(field), ctx.clock);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No pending projects." />
    </Frame>
  );
}

async function ProjectsByStatus({ ctx }: { ctx: ModuleCtx }) {
  const title = "Projects by status";
  if (!ctx.projects) return noAccess(ctx, title);
  const ids = await projectStatusIds();
  const slices = await slicesBy("projects", ctx.projects, filterConditions("projects", ctx.filter), "statusId", ids.statuses, ctx.clock);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No projects." />
    </Frame>
  );
}

async function ProjectsOverEstimate({ ctx }: { ctx: ModuleCtx }) {
  const title = "Projects over their estimate";
  if (!ctx.projects) return noAccess(ctx, title);
  const ids = await projectStatusIds();
  const conditions: Condition[] = [...filterConditions("projects", ctx.filter), { field: "statusId", operator: "is", value: ids.pending.length ? ids.pending : "-" }];
  // Pending projects with an estimate; their time logged and cost as the project's page shows them.
  const candidates = await db.project.findMany({
    where: { AND: [ctx.projects, conditionsWhere("projects", conditions, ctx.clock) as Prisma.ProjectWhereInput, { OR: [{ estimatedHours: { not: null } }, { estimatedCost: { not: null } }] }] },
    select: { id: true, number: true, title: true, estimatedHours: true, estimatedCost: true, actualCost: true },
    take: 500,
  });
  const logged = await loggedTime(candidates.map((p) => p.id));
  const over = candidates
    .map((p) => {
      const actual = projectActualFigures({ actualCost: p.actualCost }, logged.get(p.id));
      const hoursOver = p.estimatedHours !== null && actual.hours !== null && actual.hours > p.estimatedHours;
      const costOver = p.estimatedCost !== null && actual.cost !== null && actual.cost > Number(p.estimatedCost);
      return { ...p, actual, hoursOver, costOver };
    })
    .filter((p) => p.hoursOver || p.costOver);
  return (
    <Frame title={`${title} (${over.length})`} dashboard={ctx.dashboard}>
      {over.length === 0 ? empty("No pending project is over its estimate.") : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {over.slice(0, 10).map((p) => (
          <li key={p.id} className="flex justify-between gap-3 py-1.5">
            <Link href={`/projects/${p.id}`} className="min-w-0 truncate text-indigo-700 hover:underline">
              {p.title}
            </Link>
            <span className="shrink-0 text-xs text-red-700">
              {[p.hoursOver ? `${p.actual.hours} of ${p.estimatedHours} h` : null, p.costOver ? `cost ${p.actual.cost} of ${Number(p.estimatedCost)}` : null].filter(Boolean).join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}
