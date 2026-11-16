import { trackView } from "@/lib/recent";
import { RecordFieldValues } from "@/components/record-field-inputs";
import { ciFieldDefs } from "@/lib/record-fields";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Table, Td } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuItem, ModuleIcon, RecordScreen } from "@/components/screens";
import { baselineConfigWhereFor } from "@/lib/cmdb/baselines";
import { canManageViews } from "@/lib/cmdb/business-views";
import { HistoryTab } from "@/components/work-tabs";
import { requireUser } from "@/lib/auth/session";
import { ciWhereFor, impactAnalysis, neighbourhood } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { addRelationshipAction, deleteDowntimeAction, removeRelationshipAction, retireCiAction, saveDowntimeAction } from "../actions";
import { toLocalInput } from "@/lib/local-time";
import { formatDateTime, formatDuration, viewerTimeZone } from "@/lib/time";
import { firstWeekday } from "@/lib/instance";
import { LIVE_DOWNTIME } from "@/lib/cmdb/downtimes";
import { DEFAULT_DOWNTIME_PERIOD, DOWNTIME_PERIODS, downtimeSummary, inPeriod, isDowntimePeriod, periodRange } from "@/lib/cmdb/downtime-summary";

const TABS = [
  ["relationships", "Relationships"],
  ["downtimes", "Downtimes"],
  ["map", "Map"],
  ["impact", "Impact"],
  ["baselines", "Baselines"],
  ["history", "History"],
] as const;

const HISTORY_LABELS = {
  "ci.created": "CI added",
  "ci.updated": "Updated",
  "ci.related": "Relationship added",
  "ci.unrelated": "Relationship removed",
  "ci.deleted": "Deleted",
  "ci.downtime_added": "Downtime added",
  "ci.downtime_updated": "Downtime changed",
  "ci.downtime_deleted": "Downtime deleted",
  "ci.downtime_removed": "Taken off a downtime",
  "release.linked": "Linked to a release",
  "release.unlinked": "Unlinked from a release",
  "problem.linked": "Linked to a problem",
  "problem.unlinked": "Unlinked from a problem",
  "change.linked": "Linked to a change",
  "change.unlinked": "Unlinked from a change",
};

export default async function CiPage({ params, searchParams }: PageProps<"/cmdb/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = String(sp.tab ?? "relationships");
  const depth = sp.depth === "2" ? 2 : 1;
  const scope = ciWhereFor(user, "view");
  const ci = scope
    ? await db.ci.findFirst({
        where: { AND: [scope, { id }] },
        include: { ciType: true, state: true, owner: { select: { name: true } }, managedBy: { select: { name: true } }, site: { select: { name: true } }, asset: { select: { id: true, tag: true, name: true } } },
      })
    : null;
  if (!ci || !scope) notFound();
  await trackView(user.id, "Ci", ci.id);
  const editScope = ciWhereFor(user, "edit");
  const deleteScope = ciWhereFor(user, "delete");
  const [canEdit, canDelete, types, views] = await Promise.all([
    editScope ? db.ci.count({ where: { AND: [editScope, { id }] } }).then(Boolean) : false,
    deleteScope ? db.ci.count({ where: { AND: [deleteScope, { id }] } }).then(Boolean) : false,
    db.relationshipType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.businessView.count({ where: { baseCiId: id } }),
  ]);
  const makeViews = canManageViews(user);

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/cmdb" label="CMDB" />
          {canEdit ? (
            <ActionGroup>
              <Link href={`/cmdb/${id}/edit`} className={groupItem}>
                Edit
              </Link>
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        canDelete || makeViews ? (
          <ActionsMenu>
            {makeViews ? <MenuItem href={`/cmdb/business-views/new?ci=${id}`}>New business view</MenuItem> : null}
            {canDelete ? (
              <ConfirmButton
                action={retireCiAction.bind(null, id)}
                label="Delete"
                variant="menu"
                confirm={
                  views
                    ? `Delete this CI and hide its relationships? ${views === 1 ? "The business view built on it is" : `The ${views} business views built on it are`} deleted too.`
                    : "Delete this CI and hide its relationships?"
                }
              />
            ) : null}
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="ci" size="lg" />}
      title={ci.name}
      badges={
        <>
            <Badge>{ci.ciType.name}</Badge>
            <Badge color={ci.state.color ?? "#64748b"}>{ci.state.name}</Badge>
        </>
      }
      meta={
        <>
            {ci.owner ? `Owner ${ci.owner.name}` : "No owner"}
            {ci.managedBy ? ` · managed by ${ci.managedBy.name}` : ""}
            {ci.site ? ` · ${ci.site.name}` : ""}
            {ci.asset ? (
              <>
                {" · asset "}
                <Link href={`/assets/${ci.asset.id}`} className="text-indigo-700 hover:underline">
                  {ci.asset.tag}
                </Link>
              </>
            ) : null}
        </>
      }
      tabs={TABS.map(([key, label]) => ({ key, label, href: `/cmdb/${id}?tab=${key}` }))}
      current={tab}
    >
          {ci.description ? <p className="mt-2 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{ci.description}</p> : null}

      <RecordFieldValues module="CI" values={ci.customFields} defs={await ciFieldDefs(ci.ciTypeId)} />

      {tab === "map" ? (
        <MapTab ciId={id} depth={depth} user={user} />
      ) : tab === "impact" ? (
        <ImpactTab ciId={id} user={user} />
      ) : tab === "downtimes" ? (
        <DowntimesTab
          ciId={id}
          canEdit={canEdit}
          user={user}
          view={typeof sp.dt === "string" ? sp.dt : "all"}
          period={{ key: isDowntimePeriod(sp.period) ? sp.period : DEFAULT_DOWNTIME_PERIOD, from: typeof sp.from === "string" ? sp.from : null, to: typeof sp.to === "string" ? sp.to : null }}
        />
      ) : tab === "baselines" ? (
        <BaselinesTab ciId={id} user={user} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Ci", id }} labels={HISTORY_LABELS} />
      ) : (
        <RelationshipsTab ciId={id} canEdit={canEdit} user={user} types={types.map((t) => ({ value: t.id, label: `${t.name} / ${t.inverseName}` }))} />
      )}
    </RecordScreen>
  );
}

type ScopeUser = Parameters<typeof ciWhereFor>[0];

const when = (d: Date | null) => (d ? formatDateTime(d) : "—");

const DOWNTIME_VIEWS = [
  ["all", "All downtimes"],
  ["scheduled", "Scheduled"],
  ["active", "Active"],
  ["completed", "Completed"],
] as const;

/** Scheduled: not started; active: started, not ended; completed: ended (the reference's counts). */
function downtimeState(d: { actualStart: Date | null; actualEnd: Date | null }) {
  return d.actualEnd ? "completed" : d.actualStart ? "active" : "scheduled";
}

/** How long it took (actual, once ended) or is planned to take, as "2 h 30 min". */
function duration(d: { scheduledStart: Date; scheduledEnd: Date; actualStart: Date | null; actualEnd: Date | null }) {
  const [from, to] = d.actualStart && d.actualEnd ? [d.actualStart, d.actualEnd] : [d.scheduledStart, d.scheduledEnd];
  const min = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  return [days && `${days} d`, hours && `${hours} h`, (min % 60 || !(days || hours)) && `${min % 60} min`].filter(Boolean).join(" ");
}

/**
 * The CI's downtimes in the period (each may cover several CIs), and those planned on its
 * changes (read here, kept on the change), with the reference's Downtime Summary: how much of
 * the period the CI was down.
 */
async function DowntimesTab({ ciId, canEdit, user, view, period }: { ciId: string; canEdit: boolean; user: ScopeUser; view: string; period: { key: (typeof DOWNTIME_PERIODS)[number][0]; from: string | null; to: string | null } }) {
  const editable = ciWhereFor(user, "edit");
  const now = new Date();
  const range = periodRange(period.key, now, viewerTimeZone(), { weekStart: await firstWeekday(), from: period.from, to: period.to });
  const [all, changeLinks, types, ciChoices, self] = await Promise.all([
    db.ciDowntime.findMany({
      where: { AND: [LIVE_DOWNTIME, { cis: { some: { ciId } } }] },
      orderBy: { scheduledStart: "desc" },
      include: { type: { select: { name: true } }, release: { select: { number: true } }, change: { select: { number: true } }, cis: { include: { ci: { select: { id: true, name: true, isDeleted: true } } } } },
      take: 200,
    }),
    db.changeCi.findMany({
      where: { ciId, change: { isDeleted: false, downtimeStart: { not: null } } },
      include: { change: { select: { number: true, title: true, downtimeStart: true, downtimeEnd: true, downtimeType: { select: { name: true } } } } },
    }),
    db.downtimeType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    // CIs a downtime may cover: those the person may change (this one first in the list).
    editable && canEdit ? db.ci.findMany({ where: editable, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true } }) : [],
    db.ci.findUnique({ where: { id: ciId }, select: { id: true, name: true } }),
  ]);
  // Only the downtimes that touch the period are listed and counted; the summary adds them up.
  const inRange = all.filter((d) => inPeriod(d, range, now));
  const changesInRange = changeLinks.filter((l) => l.change.downtimeStart && l.change.downtimeEnd && inPeriod({ scheduledStart: l.change.downtimeStart, scheduledEnd: l.change.downtimeEnd, actualStart: null, actualEnd: null }, range, now));
  const summary = downtimeSummary(inRange, range, now);
  const counts = { all: inRange.length, scheduled: 0, active: 0, completed: 0 } as Record<string, number>;
  for (const d of inRange) counts[downtimeState(d)]++;
  const current = DOWNTIME_VIEWS.some(([k]) => k === view) ? view : "all";
  const downtimes = current === "all" ? inRange : inRange.filter((d) => downtimeState(d) === current);
  const periodQuery = [period.key !== DEFAULT_DOWNTIME_PERIOD ? `period=${period.key}` : "", period.from ? `from=${encodeURIComponent(period.from)}` : "", period.to ? `to=${encodeURIComponent(period.to)}` : ""].filter(Boolean).map((q) => `&${q}`).join("");
  const bars: [string, number, string, string][] = [
    ["Total time", 100, "bg-slate-300", formatDuration(summary.totalMinutes)],
    ["Uptime", summary.upPercent, "bg-emerald-500", formatDuration(summary.upMinutes)],
    ["Downtime", summary.downPercent, "bg-red-500", formatDuration(summary.downMinutes)],
  ];
  const typeOpts = types.map((t) => ({ value: t.id, label: t.name }));
  const fields = (idp: string, d?: (typeof all)[number]) => {
    const involved = d ? d.cis.map((l) => l.ci) : [];
    // Keep CIs already on the downtime selectable even when out of the person's reach.
    // This CI is always there (it may fall outside the first 500 in a large CMDB).
    const choices = [...ciChoices];
    for (const c of [...(self ? [self] : []), ...involved]) if (!choices.some((x) => x.id === c.id)) choices.push(c);
    const picked = d ? involved.map((c) => c.id) : [ciId];
    return (
    <>
      <Field label="Description" name="description" id={`${idp}description`}>
        <Input id={`${idp}description`} name="description" defaultValue={d?.description ?? ""} />
        <FieldError name="description" />
      </Field>
      <Field label="Downtime type" name="typeId" id={`${idp}type`}>
        <Select id={`${idp}type`} name="typeId" options={typeOpts} placeholder="— None —" defaultValue={d?.typeId ?? ""} />
      </Field>
      <Field label="Scheduled start" name="scheduledStart" id={`${idp}start`}>
        <Input id={`${idp}start`} name="scheduledStart" type="datetime-local" defaultValue={toLocalInput(d?.scheduledStart)} />
        <FieldError name="scheduledStart" />
      </Field>
      <Field label="Scheduled end" name="scheduledEnd" id={`${idp}end`}>
        <Input id={`${idp}end`} name="scheduledEnd" type="datetime-local" defaultValue={toLocalInput(d?.scheduledEnd)} />
        <FieldError name="scheduledEnd" />
      </Field>
      <Field label="Actual start" name="actualStart" id={`${idp}astart`}>
        <Input id={`${idp}astart`} name="actualStart" type="datetime-local" defaultValue={toLocalInput(d?.actualStart)} />
      </Field>
      <Field label="Actual end" name="actualEnd" id={`${idp}aend`}>
        <Input id={`${idp}aend`} name="actualEnd" type="datetime-local" defaultValue={toLocalInput(d?.actualEnd)} />
        <FieldError name="actualEnd" />
      </Field>
      <div className="sm:col-span-2">
      <Field label="CIs involved" name="ciIds" id={`${idp}cis`} hint="One downtime for all of them. Hold Ctrl (Cmd on a Mac) to pick several.">
        <select
          id={`${idp}cis`}
          name="ciIds"
          multiple
          defaultValue={picked}
          size={Math.min(6, Math.max(3, choices.length))}
          className="mt-1 block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] leading-5 text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
        >
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <FieldError name="ciIds" />
      </Field>
      </div>
    </>
    );
  };
  return (
    <div className="space-y-4">
      {/* The period the tab shows (the reference's time filter) and the summary of it. */}
      <form method="get" aria-label="Downtime period" className="flex flex-wrap items-end gap-3 text-sm">
        <input type="hidden" name="tab" value="downtimes" />
        {current !== "all" ? <input type="hidden" name="dt" value={current} /> : null}
        <Field label="Period" name="period">
          <Select name="period" options={DOWNTIME_PERIODS.map(([value, label]) => ({ value, label }))} defaultValue={period.key} />
        </Field>
        <Field label="From" name="from" hint="For a custom range.">
          <Input name="from" type="date" defaultValue={period.from ?? ""} />
        </Field>
        <Field label="To" name="to">
          <Input name="to" type="date" defaultValue={period.to ?? ""} />
        </Field>
        <button type="submit" className="h-[2rem] rounded border border-sd-input bg-white px-3 text-[0.8667rem] text-sd-text hover:bg-slate-50">
          Apply
        </button>
      </form>
      <details className="rounded-md border border-sd-border bg-white p-3" data-item="downtime-summary">
        <summary className="cursor-pointer text-sm font-medium text-sd-title">Downtime summary</summary>
        <p className="mt-2 text-sm text-sd-muted">
          Downtime from {formatDateTime(summary.from)} to {formatDateTime(summary.to)}
          {summary.totalMinutes ? "" : " — nothing to add up yet."}
        </p>
        <dl className="mt-3 space-y-2 text-sm">
          {bars.map(([label, pct, color, time]) => (
            <div key={label} className="grid grid-cols-[6rem_1fr_9rem] items-center gap-3">
              <dt className="text-sd-muted">{label}</dt>
              <dd>
                <div className="h-3 rounded bg-slate-100">
                  <div className={`h-3 rounded ${color}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                </div>
              </dd>
              <dd className="text-right tabular-nums" data-bar={label.toLowerCase().replace(" ", "-")}>
                {pct}% <span className="text-sd-muted">({time})</span>
              </dd>
            </div>
          ))}
        </dl>
      </details>
      <nav aria-label="Downtime views" className="flex flex-wrap gap-2 text-sm">
        {DOWNTIME_VIEWS.map(([key, label]) => (
          <Link
            key={key}
            href={`/cmdb/${ciId}?tab=downtimes${key === "all" ? "" : `&dt=${key}`}${periodQuery}`}
            aria-current={key === current ? "page" : undefined}
            className={`rounded-md px-2.5 py-1 ${key === current ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {label} ({counts[key]})
          </Link>
        ))}
      </nav>
      <Table head={["Description", "Type", "Scheduled", "Actual", "Duration", "CIs involved", "From", ""]} empty="No downtimes in this period.">
        {downtimes.map((d) => (
          <tr key={d.id}>
            <Td>{d.description}</Td>
            <Td>{d.type?.name ?? "—"}</Td>
            <Td>
              {when(d.scheduledStart)} → {when(d.scheduledEnd)}
            </Td>
            <Td>
              {when(d.actualStart)} → {when(d.actualEnd)}
            </Td>
            <Td className="whitespace-nowrap">{duration(d)}</Td>
            <Td>
              {d.cis
                .filter((l) => !l.ci.isDeleted)
                .map((l, i) => (
                  <span key={l.ci.id}>
                    {i ? ", " : ""}
                    {l.ci.id === ciId ? (
                      l.ci.name
                    ) : (
                      <Link href={`/cmdb/${l.ci.id}?tab=downtimes`} className="text-indigo-700 hover:underline">
                        {l.ci.name}
                      </Link>
                    )}
                  </span>
                ))}
            </Td>
            <Td>
              {d.release ? (
                <Link href={`/releases/${d.release.number}?tab=planning`} className="text-indigo-700 hover:underline">
                  Release
                </Link>
              ) : d.change ? (
                // Phase 207: a change's own downtime, kept on the change.
                <Link href={`/changes/${d.change.number}?tab=planning`} className="text-indigo-700 hover:underline">
                  Change
                </Link>
              ) : (
                "CMDB"
              )}
            </Td>
            <Td className="text-right">
              {canEdit && !d.release && !d.change ? (
                <div className="flex justify-end gap-2">
                  <details className="text-left">
                    <summary className="cursor-pointer text-sm text-indigo-700">Edit</summary>
                    <ActionForm action={saveDowntimeAction.bind(null, ciId, d.id)} submitLabel="Save downtime" className="mt-2 grid w-[min(36rem,80vw)] gap-3 sm:grid-cols-2">
                      {fields(`dt-${d.id}-`, d)}
                    </ActionForm>
                  </details>
                  <ConfirmButton
                    action={deleteDowntimeAction.bind(null, ciId, d.id)}
                    label="Delete"
                    variant="ghost"
                    confirm={d.cis.length > 1 ? "Delete this downtime? It goes from every CI involved." : "Delete this downtime?"}
                  />
                </div>
              ) : null}
            </Td>
          </tr>
        ))}
        {changesInRange.map((l) => (
          <tr key={`change-${l.changeId}`}>
            <Td>
              <Link href={`/changes/${l.change.number}`} className="text-indigo-700 hover:underline">
                {l.change.title}
              </Link>
            </Td>
            <Td>{l.change.downtimeType?.name ?? "—"}</Td>
            <Td>
              {when(l.change.downtimeStart)} → {when(l.change.downtimeEnd)}
            </Td>
            <Td>—</Td>
            <Td className="whitespace-nowrap">{l.change.downtimeStart && l.change.downtimeEnd ? duration({ scheduledStart: l.change.downtimeStart, scheduledEnd: l.change.downtimeEnd, actualStart: null, actualEnd: null }) : "—"}</Td>
            <Td>—</Td>
            <Td>Change</Td>
            <Td />
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold">Add downtime</h3>
          <ActionForm action={saveDowntimeAction.bind(null, ciId, null)} submitLabel="Add downtime" className="grid max-w-3xl gap-3 sm:grid-cols-2">
            {fields("dt-new-")}
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}

async function RelationshipsTab({ ciId, canEdit, user, types }: { ciId: string; canEdit: boolean; user: ScopeUser; types: { value: string; label: string }[] }) {
  const scope = ciWhereFor(user, "view")!;
  const [outgoing, incoming, problems, changes] = await Promise.all([
    db.ciRelationship.findMany({ where: { fromId: ciId, to: scope }, include: { type: true, to: { include: { ciType: true } } } }),
    db.ciRelationship.findMany({ where: { toId: ciId, from: scope }, include: { type: true, from: { include: { ciType: true } } } }),
    db.problemCi.findMany({ where: { ciId, problem: { isDeleted: false } }, include: { problem: { select: { number: true, title: true } } } }),
    db.changeCi.findMany({ where: { ciId, change: { isDeleted: false } }, include: { change: { select: { number: true, title: true } } } }),
  ]);
  const rows = [
    ...outgoing.map((r) => ({ id: r.id, label: r.type.name, other: r.to })),
    ...incoming.map((r) => ({ id: r.id, label: r.type.inverseName, other: r.from })),
  ].sort((a, b) => a.label.localeCompare(b.label) || a.other.name.localeCompare(b.other.name));
  return (
    <div className="space-y-4">
      <Table head={["This CI…", "CI", "Type", ""]} empty="No relationships yet.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td>{r.label}</Td>
            <Td>
              <Link href={`/cmdb/${r.other.id}`} className="text-indigo-700 hover:underline">
                {r.other.name}
              </Link>
            </Td>
            <Td>{r.other.ciType.name}</Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={removeRelationshipAction.bind(null, ciId, r.id)} label="Remove" variant="ghost" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold">Add a relationship</h3>
          <ActionForm action={addRelationshipAction.bind(null, ciId)} submitLabel="Add" className="grid gap-3 sm:grid-cols-3">
            <Field label="Direction" name="direction">
              <Select
                name="direction"
                options={[
                  { value: "out", label: "This CI → other (first word)" },
                  { value: "in", label: "Other → this CI (second word)" },
                ]}
              />
            </Field>
            <Field label="Relationship" name="typeId">
              <Select name="typeId" options={types} placeholder="— Select —" />
            </Field>
            <Field label="Other CI (exact name)" name="other">
              <Input name="other" />
              <FieldError name="other" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {problems.length || changes.length ? (
        <Card className="p-4 text-sm">
          <h3 className="mb-2 font-semibold">Linked records</h3>
          <ul className="space-y-1">
            {problems.map((p) => (
              <li key={p.problemId}>
                <Link href={`/problems/${p.problem.number}`} className="text-indigo-700 hover:underline">
                  Problem #{p.problem.number} {p.problem.title}
                </Link>
              </li>
            ))}
            {changes.map((c) => (
              <li key={c.changeId}>
                <Link href={`/changes/${c.change.number}`} className="text-indigo-700 hover:underline">
                  Change #{c.change.number} {c.change.title}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

/** The baselines that captured this CI, newest first, each with a way to compare it with now. */
async function BaselinesTab({ ciId, user }: { ciId: string; user: ScopeUser }) {
  const configs = baselineConfigWhereFor(user);
  const rows = configs
    ? await db.baselineCi.findMany({
        where: { ciId, baseline: { configuration: configs } },
        orderBy: { baseline: { createdAt: "desc" } },
        take: 100,
        select: { baseline: { select: { version: true, name: true, createdAt: true, configuration: { select: { id: true, name: true } } } } },
      })
    : [];
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">Baselines that captured this CI. Compare one with the CI as it is now to see what changed since.</p>
      <Table head={["Baseline configuration", "Baseline", "Taken on", ""]} empty="No baseline has captured this CI yet.">
        {rows.map(({ baseline: b }) => (
          <tr key={`${b.configuration.id}-${b.version}`}>
            <Td>
              <Link href={`/cmdb/baselines/${b.configuration.id}`} className="text-indigo-700 hover:underline">
                {b.configuration.name}
              </Link>
            </Td>
            <Td>
              <Link href={`/cmdb/baselines/${b.configuration.id}/versions/${b.version}`} className="text-indigo-700 hover:underline">
                Version {b.version} · {b.name}
              </Link>
            </Td>
            <Td className="whitespace-nowrap">{formatDateTime(b.createdAt)}</Td>
            <Td className="text-right">
              <Link href={`/cmdb/baselines/${b.configuration.id}/versions/${b.version}/cis/${ciId}`} className="text-indigo-700 hover:underline" aria-label={`Compare version ${b.version} of ${b.configuration.name} with now`}>
                Compare with now
              </Link>
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

async function ImpactTab({ ciId, user }: { ciId: string; user: ScopeUser }) {
  const { impacted, truncated } = await impactAnalysis([ciId]);
  const scope = ciWhereFor(user, "view")!;
  const visible = new Set((await db.ci.findMany({ where: { AND: [scope, { id: { in: impacted.map((i) => i.id) } }] }, select: { id: true } })).map((c) => c.id));
  const shown = impacted.filter((i) => visible.has(i.id));
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-600">If this CI fails, these are affected, nearest first.</p>
      <Table head={["CI", "Type", "Steps away"]} empty="Nothing depends on this CI.">
        {shown.map((i) => (
          <tr key={i.id}>
            <Td>
              <Link href={`/cmdb/${i.id}`} className="text-indigo-700 hover:underline">
                {i.ci.name}
              </Link>
            </Td>
            <Td>{i.ci.ciType.name}</Td>
            <Td className="tabular-nums">{i.depth}</Td>
          </tr>
        ))}
      </Table>
      {shown.length < impacted.length ? <p className="text-xs text-slate-500">{impacted.length - shown.length} more are outside your access.</p> : null}
      {truncated ? <p className="text-xs text-amber-700">The list was cut short; the chain goes further.</p> : null}
    </div>
  );
}

async function MapTab({ ciId, depth, user }: { ciId: string; depth: 1 | 2; user: ScopeUser }) {
  const scope = ciWhereFor(user, "view")!;
  const { cis, rels, capped } = await neighbourhood(ciId, depth, 50);
  const visible = new Set((await db.ci.findMany({ where: { AND: [scope, { id: { in: cis.map((c) => c.id) } }] }, select: { id: true } })).map((c) => c.id));
  const nodes = cis.filter((c) => visible.has(c.id));
  const edges = rels.filter((r) => visible.has(r.fromId) && visible.has(r.toId));
  // Ring layout: the CI in the middle, direct neighbours on the inner ring, the rest outside.
  const ring = new Map<string, number>([[ciId, 0]]);
  for (const e of edges) {
    if (e.fromId === ciId && !ring.has(e.toId)) ring.set(e.toId, 1);
    if (e.toId === ciId && !ring.has(e.fromId)) ring.set(e.fromId, 1);
  }
  for (const n of nodes) if (!ring.has(n.id)) ring.set(n.id, 2);
  const W = 900;
  const H = depth === 2 ? 640 : 460;
  const cx = W / 2;
  const cy = H / 2;
  const pos = new Map<string, { x: number; y: number }>();
  for (const level of [0, 1, 2]) {
    const ids = nodes.filter((n) => ring.get(n.id) === level).map((n) => n.id);
    const r = level === 0 ? 0 : level === 1 ? 170 : 290;
    ids.forEach((nid, i) => {
      const a = (2 * Math.PI * i) / Math.max(ids.length, 1) - Math.PI / 2 + (level === 2 ? Math.PI / Math.max(ids.length, 1) : 0);
      pos.set(nid, { x: cx + r * Math.cos(a) * (W / H > 1.5 ? 1.5 : 1), y: cy + r * Math.sin(a) * (level === 2 ? 0.95 : 1) });
    });
  }
  const short = (s: string) => (s.length > 20 ? `${s.slice(0, 19)}…` : s);
  return (
    <div className="space-y-3">
      <div className="flex gap-2 text-sm">
        <Link href={`/cmdb/${ciId}?tab=map&depth=1`} className={`rounded-md px-2.5 py-1 ${depth === 1 ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
          Direct
        </Link>
        <Link href={`/cmdb/${ciId}?tab=map&depth=2`} className={`rounded-md px-2.5 py-1 ${depth === 2 ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
          Two steps
        </Link>
      </div>
      <Card className="overflow-x-auto p-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[640px]" role="img" aria-label="Relationship map">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="fill-slate-400" />
            </marker>
          </defs>
          {edges.map((e) => {
            const a = pos.get(e.fromId);
            const b = pos.get(e.toId);
            if (!a || !b) return null;
            // Stop the line at the edge of the target box.
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const s = Math.min(1, dx ? 72 / Math.abs(dx) : Infinity, dy ? 20 / Math.abs(dy) : Infinity);
            const ex = b.x - dx * s;
            const ey = b.y - dy * s;
            return (
              <g key={e.id}>
                <line x1={a.x} y1={a.y} x2={ex} y2={ey} className="stroke-slate-300" strokeWidth={1.5} markerEnd="url(#arrow)" />
                <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" className="fill-slate-500 text-[0.7333rem]">
                  {e.type.name}
                </text>
              </g>
            );
          })}
          {nodes.map((n) => {
            const p = pos.get(n.id)!;
            const center = n.id === ciId;
            return (
              <a key={n.id} href={`/cmdb/${n.id}?tab=map&depth=${depth}`}>
                <rect x={p.x - 70} y={p.y - 18} width={140} height={36} rx={8} className={center ? "fill-indigo-600" : "fill-white stroke-slate-300"} strokeWidth={1} />
                <text x={p.x} y={p.y - 2} textAnchor="middle" className={`text-[0.8rem] font-medium ${center ? "fill-white" : "fill-slate-800"}`}>
                  {short(n.name)}
                </text>
                <text x={p.x} y={p.y + 12} textAnchor="middle" className={`text-[0.6667rem] ${center ? "fill-indigo-100" : "fill-slate-500"}`}>
                  {short(n.ciType.name)}
                </text>
              </a>
            );
          })}
        </svg>
      </Card>
      {capped ? <p className="text-xs text-amber-700">Showing the first 50 CIs. Open a neighbour to see more around it.</p> : null}
      <Table head={["From", "Relationship", "To"]} empty="No relationships to draw.">
        {edges.map((e) => (
          <tr key={e.id}>
            <Td>{nodes.find((n) => n.id === e.fromId)?.name}</Td>
            <Td>{e.type.name}</Td>
            <Td>{nodes.find((n) => n.id === e.toId)?.name}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
