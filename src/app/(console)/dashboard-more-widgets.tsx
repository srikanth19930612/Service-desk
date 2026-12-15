// Phase 373: the Releases, Purchases, Contracts, CMDB and Software dashboards' widgets. As on the
// Phase 367 dashboards, each counts only what the person may see (the module's view scope), narrowed
// by the dashboard's site (and group, for releases), and every tile, bar and slice opens the list
// with exactly those records: releases and purchase orders through the list's custom-view criteria,
// contracts, CIs and software through their own list filters.
import Link from "next/link";
import { Ban, CalendarClock, CalendarX, CircleCheck, Clock as ClockIcon, FileSignature, FileText, Hourglass, Inbox, KeyRound, Network, PackageCheck, PackageX, ShieldAlert, ShoppingCart, Wrench } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { COMPLIANCE_LABEL, COMPLIANCE_STATUSES, expiringWindow, softwareHref } from "@/lib/assets/software-filter";
import { complianceReport } from "@/lib/assets/software";
import { cmdbListHref } from "@/lib/cmdb/list-filter";
import { contractFilterWhere, contractListHref } from "@/lib/contracts/list-filter";
import { contractViewWhere, CONTRACT_VIEWS } from "@/lib/contracts/views";
import type { WidgetKey } from "@/lib/dashboard-layout";
import { conditionsWhere, countWhere, cvHref, dayFrom, filterConditions, OPEN_PURCHASE, OPEN_RELEASE, slicesBy, type Slice } from "@/lib/dashboard-modules";
import { db } from "@/lib/db";
import { PURCHASE_STATUS_LABEL, PURCHASE_STATUSES } from "@/lib/purchases/labels";
import type { Condition } from "@/lib/record-criteria";
import { RELEASE_STAGES } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { Frame } from "./dashboard-charts";
import { empty, HUES, type ModuleCtx, noAccess, SliceBars, SliceDonut, TileRow } from "./dashboard-module-widgets";

export function MoreWidget({ k, ctx }: { k: WidgetKey; ctx: ModuleCtx }) {
  switch (k) {
    case "rel-overview":
      return <ReleaseOverview ctx={ctx} />;
    case "rel-by-stage":
      return <ReleasesBy ctx={ctx} field="stage" title="Open releases by stage" />;
    case "rel-by-status":
      return <ReleasesBy ctx={ctx} field="statusId" title="Open releases by status" />;
    case "rel-by-type":
      return <ReleasesBy ctx={ctx} field="typeId" title="Open releases by type" />;
    case "rel-by-priority":
      return <ReleasesBy ctx={ctx} field="priorityId" title="Open releases by priority" />;
    case "rel-by-manager":
      return <ReleasesBy ctx={ctx} field="managerId" title="Open releases by release manager" />;
    case "pur-overview":
      return <PurchaseOverview ctx={ctx} />;
    case "pur-by-status":
      return <PurchasesByStatus ctx={ctx} />;
    case "pur-by-vendor":
      return <PurchasesBy ctx={ctx} field="vendorId" title="Open purchase orders by vendor" />;
    case "pur-by-cost-center":
      return <PurchasesBy ctx={ctx} field="costCenterId" title="Open purchase orders by cost center" />;
    case "pur-expected":
      return <PurchasesExpected ctx={ctx} />;
    case "ctr-overview":
      return <ContractOverview ctx={ctx} />;
    case "ctr-by-type":
      return <ContractsBy ctx={ctx} by="type" title="Open contracts by type" />;
    case "ctr-by-vendor":
      return <ContractsBy ctx={ctx} by="vendor" title="Open contracts by vendor" />;
    case "ctr-expiring":
      return <ContractsExpiring ctx={ctx} />;
    case "cmdb-overview":
      return <CmdbOverview ctx={ctx} />;
    case "cmdb-by-type":
      return <CisBy ctx={ctx} by="type" title="Configuration items by type" />;
    case "cmdb-by-state":
      return <CisBy ctx={ctx} by="state" title="Configuration items by state" />;
    case "cmdb-by-site":
      return <CisBy ctx={ctx} by="site" title="Configuration items by site" />;
    case "sw-overview":
      return <SoftwareOverview ctx={ctx} />;
    case "sw-compliance":
      return <SoftwareCompliance ctx={ctx} />;
    case "sw-by-category":
      return <SoftwareByCategory ctx={ctx} />;
    default:
      return null;
  }
}

const named = { select: { id: true, name: true } } as const;
const byName = { orderBy: { name: "asc" as const }, ...named };

// ---------------------------------------------------------------- Releases

async function releaseLookups(field: string): Promise<{ id: string; name: string }[]> {
  switch (field) {
    case "stage":
      return RELEASE_STAGES.map((s) => ({ id: s.key, name: s.label }));
    case "statusId":
      return db.stageStatus.findMany({ where: { module: "RELEASE" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named });
    case "typeId":
      return db.releaseType.findMany(byName);
    case "priorityId":
      return db.priority.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named });
    case "managerId":
      return db.user.findMany({ where: { userType: "TECHNICIAN" }, ...byName });
    default:
      return [];
  }
}

async function ReleaseOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Releases overview";
  if (!ctx.releases) return noAccess(ctx, title);
  const scope = ctx.releases;
  const f = filterConditions("releases", ctx.filter);
  const open = [...f, OPEN_RELEASE];
  const today = dayFrom(ctx.clock, 0);
  const sets: { label: string; conditions: Condition[]; hue: (typeof HUES)["blue"]; Icon: typeof Inbox }[] = [
    { label: "Open", conditions: open, hue: HUES.blue, Icon: Inbox },
    { label: "Without a release manager", conditions: [...open, { field: "managerId", operator: "isEmpty" }], hue: HUES.pink, Icon: Wrench },
    { label: "Starting in the next 7 days", conditions: [...open, { field: "scheduledStart", operator: "between", value: [today, dayFrom(ctx.clock, 6)] }], hue: HUES.violet, Icon: CalendarClock },
    { label: "Past the scheduled end", conditions: [...open, { field: "scheduledEnd", operator: "lt", value: today }], hue: HUES.red, Icon: CalendarX },
    { label: "Completed in the last 30 days", conditions: [...f, { field: "completedAt", operator: "between", value: [dayFrom(ctx.clock, -29), today] }], hue: HUES.green, Icon: CircleCheck },
  ];
  const counts = await Promise.all(sets.map((s) => countWhere("releases", scope, s.conditions, ctx.clock)));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: cvHref("releases", s.conditions), ...s.hue, Icon: s.Icon }))} />
    </div>
  );
}

async function ReleasesBy({ ctx, field, title }: { ctx: ModuleCtx; field: string; title: string }) {
  if (!ctx.releases) return noAccess(ctx, title);
  const base = [...filterConditions("releases", ctx.filter), OPEN_RELEASE];
  const slices = await slicesBy("releases", ctx.releases, base, field, await releaseLookups(field), ctx.clock, field === "managerId" ? "Unassigned" : "Not set");
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {field === "stage" || field === "managerId" ? <SliceBars as={ctx.chart} label={title} slices={slices} emptyText="No open releases." /> : <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No open releases." />}
    </Frame>
  );
}

// ---------------------------------------------------------------- Purchases

const isStatus = (s: string): Condition => ({ field: "status", operator: "is", value: s });

async function PurchaseOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Purchase orders overview";
  if (!ctx.purchases) return noAccess(ctx, title);
  const scope = ctx.purchases;
  const f = filterConditions("purchases", ctx.filter);
  const sets: { label: string; conditions: Condition[]; hue: (typeof HUES)["blue"]; Icon: typeof Inbox }[] = [
    { label: "Waiting for approval", conditions: [...f, isStatus("PENDING_APPROVAL")], hue: HUES.amber, Icon: Hourglass },
    { label: "Approved", conditions: [...f, isStatus("APPROVED")], hue: HUES.green, Icon: CircleCheck },
    { label: "Ordered", conditions: [...f, isStatus("ORDERED")], hue: HUES.blue, Icon: ShoppingCart },
    { label: "Partly received", conditions: [...f, isStatus("PARTLY_RECEIVED")], hue: HUES.violet, Icon: PackageCheck },
    { label: "Past the required date", conditions: [...f, OPEN_PURCHASE, { field: "requiredBy", operator: "lt", value: dayFrom(ctx.clock, 0) }], hue: HUES.red, Icon: CalendarX },
  ];
  const counts = await Promise.all(sets.map((s) => countWhere("purchases", scope, s.conditions, ctx.clock)));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: cvHref("purchases", s.conditions), ...s.hue, Icon: s.Icon }))} />
    </div>
  );
}

async function PurchasesByStatus({ ctx }: { ctx: ModuleCtx }) {
  const title = "Purchase orders by status";
  if (!ctx.purchases) return noAccess(ctx, title);
  const options = PURCHASE_STATUSES.map((s) => ({ id: s, name: PURCHASE_STATUS_LABEL[s].label }));
  const slices = await slicesBy("purchases", ctx.purchases, filterConditions("purchases", ctx.filter), "status", options, ctx.clock);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceBars as={ctx.chart} label={title} slices={slices} emptyText="No purchase orders." />
    </Frame>
  );
}

async function PurchasesBy({ ctx, field, title }: { ctx: ModuleCtx; field: "vendorId" | "costCenterId"; title: string }) {
  if (!ctx.purchases) return noAccess(ctx, title);
  const base = [...filterConditions("purchases", ctx.filter), OPEN_PURCHASE];
  const options = field === "vendorId" ? await db.vendor.findMany(byName) : await db.costCenter.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named });
  const slices = await slicesBy("purchases", ctx.purchases, base, field, options, ctx.clock);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No open purchase orders." />
    </Frame>
  );
}

async function PurchasesExpected({ ctx }: { ctx: ModuleCtx }) {
  const title = "Orders expected in the next 7 days";
  if (!ctx.purchases) return noAccess(ctx, title);
  const conditions: Condition[] = [...filterConditions("purchases", ctx.filter), OPEN_PURCHASE, { field: "expectedAt", operator: "between", value: [dayFrom(ctx.clock, 0), dayFrom(ctx.clock, 6)] }];
  const href = cvHref("purchases", conditions);
  const where = { AND: [ctx.purchases, conditionsWhere("purchases", conditions, ctx.clock)] } as Prisma.PurchaseOrderWhereInput;
  const [rows, total, ops] = await Promise.all([
    db.purchaseOrder.findMany({ where, orderBy: [{ expectedAt: "asc" }, { number: "asc" }], take: 8, select: { id: true, number: true, title: true, expectedAt: true, vendor: { select: { name: true } } } }),
    db.purchaseOrder.count({ where }),
    getSetting("operations"),
  ]);
  return (
    <Frame
      title={title}
      dashboard={ctx.dashboard}
      action={
        <Link href={href} className="text-sm text-indigo-700 hover:underline" aria-label={`All ${total} orders expected in the next 7 days`}>
          All ({total})
        </Link>
      }
    >
      {rows.length === 0 ? empty("No open order is expected this week.") : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((p) => (
          <li key={p.id} className="flex justify-between gap-3 py-1.5">
            <Link href={`/purchases/${p.id}`} className="min-w-0 truncate text-indigo-700 hover:underline">
              <span className="text-slate-500">{ops.purchasePrefix}{p.number}</span> {p.title}
              {p.vendor ? <span className="text-slate-500"> · {p.vendor.name}</span> : null}
            </Link>
            <span className="shrink-0 text-xs text-slate-500">{p.expectedAt ? formatDateTime(p.expectedAt).split(",")[0] : ""}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

// ---------------------------------------------------------------- Contracts

/** The contracts in scope, in a view of the contract list, narrowed by the dashboard's site. */
function contractWhere(ctx: ModuleCtx, view: keyof typeof CONTRACT_VIEWS, more: Prisma.ContractWhereInput[] = []): Prisma.ContractWhereInput {
  return { AND: [ctx.contracts!, contractViewWhere(view, ctx.clock.now), ...contractFilterWhere({ site: ctx.filter.site, type: "", vendor: "" }), ...more] };
}

async function ContractOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Contracts overview";
  if (!ctx.contracts) return noAccess(ctx, title);
  const sets: { view: keyof typeof CONTRACT_VIEWS; label: string; hue: (typeof HUES)["blue"]; Icon: typeof Inbox }[] = [
    { view: "open", label: "Open", hue: HUES.blue, Icon: FileSignature },
    { view: "expiring_30", label: "Expiring in 30 days", hue: HUES.amber, Icon: CalendarClock },
    { view: "expiring_7", label: "Expiring in 7 days", hue: HUES.red, Icon: ClockIcon },
    { view: "expired_7", label: "Expired in the last 7 days", hue: HUES.slate, Icon: CalendarX },
    { view: "upcoming", label: "Yet to be active", hue: HUES.violet, Icon: Hourglass },
    { view: "draft", label: "Drafts", hue: HUES.pink, Icon: FileText },
  ];
  const counts = await Promise.all(sets.map((s) => db.contract.count({ where: contractWhere(ctx, s.view) })));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: contractListHref(s.view, { site: ctx.filter.site }), ...s.hue, Icon: s.Icon }))} />
    </div>
  );
}

async function ContractsBy({ ctx, by, title }: { ctx: ModuleCtx; by: "type" | "vendor"; title: string }) {
  if (!ctx.contracts) return noAccess(ctx, title);
  const column = by === "type" ? "contractTypeId" : "vendorId";
  const [groups, options] = await Promise.all([
    db.contract.groupBy({ by: [column], where: contractWhere(ctx, "open"), _count: { _all: true } }),
    by === "type" ? db.contractType.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named }) : db.vendor.findMany(byName),
  ]);
  const countOf = (id: string | null) => groups.find((g) => (g as Record<string, unknown>)[column] === id)?._count._all ?? 0;
  const slices: Slice[] = [...options.map((o) => ({ key: o.id, label: o.name, value: countOf(o.id) })), { key: "none", label: "Not set", value: countOf(null) }]
    .filter((s) => s.value > 0)
    .map((s) => ({ ...s, href: contractListHref("open", { site: ctx.filter.site, [by]: s.key }) }));
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No open contracts." />
    </Frame>
  );
}

async function ContractsExpiring({ ctx }: { ctx: ModuleCtx }) {
  const title = "Contracts expiring in the next 30 days";
  if (!ctx.contracts) return noAccess(ctx, title);
  const where = contractWhere(ctx, "expiring_30");
  const [rows, total, ops] = await Promise.all([
    db.contract.findMany({ where, orderBy: [{ endDate: "asc" }, { number: "asc" }], take: 8, select: { id: true, number: true, name: true, endDate: true } }),
    db.contract.count({ where }),
    getSetting("operations"),
  ]);
  return (
    <Frame
      title={title}
      dashboard={ctx.dashboard}
      action={
        <Link href={contractListHref("expiring_30", { site: ctx.filter.site })} className="text-sm text-indigo-700 hover:underline" aria-label={`All ${total} contracts expiring in the next 30 days`}>
          All ({total})
        </Link>
      }
    >
      {rows.length === 0 ? empty("No open contract ends in the next 30 days.") : null}
      <ul className="divide-y divide-slate-100 text-sm">
        {rows.map((c) => (
          <li key={c.id} className="flex justify-between gap-3 py-1.5">
            <Link href={`/contracts/${c.id}`} className="min-w-0 truncate text-indigo-700 hover:underline">
              <span className="text-slate-500">{ops.contractPrefix}{c.number}</span> {c.name}
            </Link>
            <span className="shrink-0 text-xs text-slate-500">{c.endDate ? formatDateTime(c.endDate).split(",")[0] : ""}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

// ---------------------------------------------------------------- CMDB

/** The CIs in scope, narrowed by the dashboard's site, as the CMDB list filters them. */
function ciWhere(ctx: ModuleCtx, more: Prisma.CiWhereInput[] = []): Prisma.CiWhereInput {
  const site = ctx.filter.site;
  return { AND: [ctx.cmdb!, ...(site ? [{ siteId: site === "none" ? null : site }] : []), ...more] };
}

async function CmdbOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "CMDB overview";
  if (!ctx.cmdb) return noAccess(ctx, title);
  const site = ctx.filter.site;
  const sets = [
    { label: "Configuration items", where: [], href: cmdbListHref({ site }), hue: HUES.blue, Icon: Network },
    { label: "In service", where: [{ state: { type: "ACTIVE" as const } }], href: cmdbListHref({ state: "active", site }), hue: HUES.green, Icon: CircleCheck },
    { label: "End of life", where: [{ state: { type: "END_OF_LIFE" as const } }], href: cmdbListHref({ state: "eol", site }), hue: HUES.slate, Icon: Ban },
  ];
  const counts = await Promise.all(sets.map((s) => db.ci.count({ where: ciWhere(ctx, s.where) })));
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={sets.map((s, i) => ({ label: s.label, value: counts[i], href: s.href, from: s.hue.from, to: s.hue.to, Icon: s.Icon }))} />
    </div>
  );
}

async function CisBy({ ctx, by, title }: { ctx: ModuleCtx; by: "type" | "state" | "site"; title: string }) {
  if (!ctx.cmdb) return noAccess(ctx, title);
  const column = by === "type" ? "ciTypeId" : by === "state" ? "stateId" : "siteId";
  const [groups, options] = await Promise.all([
    db.ci.groupBy({ by: [column], where: ciWhere(ctx), _count: { _all: true } }),
    by === "type"
      ? db.ciType.findMany(byName)
      : by === "state"
        ? db.ciState.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named })
        : db.site.findMany(byName),
  ]);
  const countOf = (id: string | null) => groups.find((g) => (g as Record<string, unknown>)[column] === id)?._count._all ?? 0;
  const site = ctx.filter.site;
  const hrefOf = (key: string) => (by === "type" ? cmdbListHref({ type: key, site }) : by === "state" ? cmdbListHref({ state: key, site }) : cmdbListHref({ site: key }));
  const slices: Slice[] = [...options.map((o) => ({ key: o.id, label: o.name, value: countOf(o.id) })), ...(by === "site" ? [{ key: "none", label: "No site", value: countOf(null) }] : [])]
    .filter((s) => s.value > 0)
    .map((s) => ({ ...s, href: hrefOf(s.key) }));
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      {by === "type" ? <SliceBars as={ctx.chart} label={title} slices={slices} emptyText="No configuration items." /> : <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No configuration items." />}
    </Frame>
  );
}

// ---------------------------------------------------------------- Software

async function SoftwareOverview({ ctx }: { ctx: ModuleCtx }) {
  const title = "Software overview";
  if (!ctx.software) return noAccess(ctx, title);
  const [licences, expiring, rows] = await Promise.all([
    db.softwareLicense.count(),
    db.softwareLicense.count({ where: { expiresAt: expiringWindow(ctx.clock.now) } }),
    complianceReport(ctx.clock.now),
  ]);
  const countOf = (s: string) => rows.filter((r) => r.status === s).length;
  const tiles = [
    { label: "Licences", value: licences, href: softwareHref({}), ...HUES.blue, Icon: KeyRound },
    { label: "Licences expiring in 30 days", value: expiring, href: softwareHref({ licences: "expiring" }), ...HUES.amber, Icon: CalendarClock },
    { label: COMPLIANCE_LABEL.UNDER_LICENSED, value: countOf("UNDER_LICENSED"), href: softwareHref({ compliance: "UNDER_LICENSED" }), ...HUES.red, Icon: ShieldAlert },
    { label: COMPLIANCE_LABEL.NO_LICENCE, value: countOf("NO_LICENCE"), href: softwareHref({ compliance: "NO_LICENCE" }), ...HUES.pink, Icon: PackageX },
    { label: COMPLIANCE_LABEL.PROHIBITED_INSTALLED, value: countOf("PROHIBITED_INSTALLED"), href: softwareHref({ compliance: "PROHIBITED_INSTALLED" }), ...HUES.violet, Icon: Ban },
  ];
  return (
    <div role="group" aria-label={title}>
      <TileRow tiles={tiles} />
    </div>
  );
}

async function SoftwareCompliance({ ctx }: { ctx: ModuleCtx }) {
  const title = "Software titles by compliance";
  if (!ctx.software) return noAccess(ctx, title);
  const rows = await complianceReport(ctx.clock.now);
  const slices: Slice[] = COMPLIANCE_STATUSES.map((s) => ({ key: s, label: COMPLIANCE_LABEL[s], value: rows.filter((r) => r.status === s).length, href: softwareHref({ compliance: s }) })).filter((s) => s.value > 0);
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceBars as={ctx.chart} label={title} slices={slices} emptyText="No software titles." />
    </Frame>
  );
}

async function SoftwareByCategory({ ctx }: { ctx: ModuleCtx }) {
  const title = "Software titles by category";
  if (!ctx.software) return noAccess(ctx, title);
  const [groups, categories] = await Promise.all([
    db.software.groupBy({ by: ["categoryId"], where: { isActive: true }, _count: { _all: true } }),
    db.softwareCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], ...named }),
  ]);
  const countOf = (id: string | null) => groups.find((g) => g.categoryId === id)?._count._all ?? 0;
  const slices: Slice[] = [...categories.map((c) => ({ key: c.id, label: c.name, value: countOf(c.id) })), { key: "none", label: "Not set", value: countOf(null) }]
    .filter((s) => s.value > 0)
    .map((s) => ({ ...s, href: softwareHref({ category: s.key }) }));
  return (
    <Frame title={title} dashboard={ctx.dashboard}>
      <SliceDonut as={ctx.chart} label={title} slices={slices} emptyText="No software titles." />
    </Frame>
  );
}
