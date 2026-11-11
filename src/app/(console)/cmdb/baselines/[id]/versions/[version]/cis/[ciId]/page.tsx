import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { BackButton, ModuleIcon, RecordScreen } from "@/components/screens";
import { Badge, cx, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { compareFields, compareRelationships, type SnapRel } from "@/lib/cmdb/baseline-diff";
import { capturedCiWhereFor, capturedOf, otherEnds, snapshotsOf, visibleCiIds, withoutHidden } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { loadBaseline, parseVersion } from "../../../../../load";

type Side = { title: string; detail: string };

/**
 * One CI of a baseline next to the same CI in another baseline of the configuration, or as
 * it is now. The earlier capture is always on the left, so "added" means added since.
 */
export default async function CompareCiPage({ params, searchParams }: PageProps<"/cmdb/baselines/[id]/versions/[version]/cis/[ciId]">) {
  const user = await requireUser();
  const { id, version: rawVersion, ciId } = await params;
  const loaded = await loadBaseline(user, id, rawVersion);
  const scope = capturedCiWhereFor(user);
  if (!loaded || !scope) notFound();
  const { config, baseline } = loaded;
  const sp = await searchParams;
  const withVersion = parseVersion(sp.with);
  const other = withVersion && withVersion !== baseline.version ? config.baselines.find((b) => b.version === withVersion) : undefined;
  const modifiedOnly = sp.fields === "modified";
  const tab = sp.tab === "added" || sp.tab === "removed" ? sp.tab : "configuration";

  const [row, ci] = await Promise.all([
    db.baselineCi.findUnique({ where: { baselineId_ciId: { baselineId: baseline.id, ciId } }, select: { ciId: true, name: true, typeName: true, fields: true, relationships: true } }),
    db.ci.findFirst({ where: { AND: [scope, { id: ciId }] }, select: { id: true, name: true, isDeleted: true } }),
  ]);
  if (!row || !ci) notFound();
  const mine = capturedOf(row);
  const otherRow = other ? await db.baselineCi.findUnique({ where: { baselineId_ciId: { baselineId: other.id, ciId } }, select: { ciId: true, name: true, typeName: true, fields: true, relationships: true } }) : null;
  const current = other ? null : (await snapshotsOf([ciId])).get(ciId);
  const theirs = other ? (otherRow ? capturedOf(otherRow) : null) : current ?? null;

  const mineSide: Side = { title: `Version ${baseline.version} · ${baseline.name}`, detail: `Taken on ${formatDateTime(baseline.createdAt)}` };
  const otherSide: Side = other ? { title: `Version ${other.version} · ${other.name}`, detail: `Taken on ${formatDateTime(other.createdAt)}` } : { title: "Current values", detail: ci.isDeleted ? "The CI has been deleted" : "The CI as it is now" };
  const earlierFirst = !other || other.version > baseline.version;
  const [leftSide, rightSide] = earlierFirst ? [mineSide, otherSide] : [otherSide, mineSide];
  const empty = { fields: [], relationships: [] };
  const [left, right] = earlierFirst ? [mine, theirs ?? empty] : [theirs ?? empty, mine];

  const visible = await visibleCiIds(user, otherEnds([left, right]));
  const l = withoutHidden(left, visible);
  const r = withoutHidden(right, visible);
  const rows = compareFields(l.fields, r.fields);
  const changed = rows.filter((x) => x.changed).length;
  const shownRows = modifiedOnly ? rows.filter((x) => x.changed) : rows;
  const { added, removed } = compareRelationships(l.relationships, r.relationships);
  const hiddenRels = left.relationships.length + right.relationships.length - l.relationships.length - r.relationships.length;

  const base = `/cmdb/baselines/${id}/versions/${baseline.version}/cis/${ciId}`;
  const link = (o: { with?: string | null; fields?: string | null; tab?: string | null }) => {
    const p = new URLSearchParams();
    const w = o.with === undefined ? (other ? String(other.version) : null) : o.with;
    const f = o.fields === undefined ? (modifiedOnly ? "modified" : null) : o.fields;
    const t = o.tab === undefined ? (tab === "configuration" ? null : tab) : o.tab;
    if (w) p.set("with", w);
    if (f) p.set("fields", f);
    if (t) p.set("tab", t);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const tabs: [string, string, number | null][] = [
    ["configuration", "Configuration", null],
    ["added", "Added relationships", added.length],
    ["removed", "Removed relationships", removed.length],
  ];
  const pill = (on: boolean) => cx("rounded-md px-2.5 py-1", on ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100");
  const missing = !theirs ? (other ? `This CI was not in version ${other.version}.` : "This CI no longer exists.") : null;

  return (
    <RecordScreen
      actions={<BackButton href={`/cmdb/baselines/${id}/versions/${baseline.version}`} label={`version ${baseline.version}`} />}
      icon={<ModuleIcon module="ci" size="lg" />}
      title={ci.isDeleted ? mine.name : ci.name}
      badges={
        <>
          <Badge>{mine.typeName}</Badge>
          {ci.isDeleted ? <Badge color="#b91c1c">Deleted since</Badge> : null}
        </>
      }
      meta={
        <>
          Compare CI versions · {config.name}
          {!ci.isDeleted ? (
            <Link href={`/cmdb/${ciId}`} className="ml-2 text-indigo-700 hover:underline">
              Open the CI
            </Link>
          ) : null}
        </>
      }
    >
      <form method="get" aria-label="Compare with" className="flex flex-wrap items-end gap-3 text-[0.8125rem]">
        {tab !== "configuration" ? <input type="hidden" name="tab" value={tab} /> : null}
        {modifiedOnly ? <input type="hidden" name="fields" value="modified" /> : null}
        <label className="block font-semibold text-sd-text">
          Compare version {baseline.version} with
          <select name="with" defaultValue={other ? String(other.version) : ""} className="mt-1 block h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-2 text-sd-title">
            <option value="">Current values</option>
            {config.baselines
              .filter((b) => b.version !== baseline.version)
              .map((b) => (
                <option key={b.id} value={b.version}>
                  Version {b.version} · {b.name}
                </option>
              ))}
          </select>
        </label>
        <button type="submit" className="h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-3 font-semibold text-sd-text hover:bg-slate-50">
          Compare
        </button>
      </form>

      <dl className="grid gap-3 sm:grid-cols-2" data-item="sides">
        {[leftSide, rightSide].map((s, i) => (
          <div key={i} className="rounded-[0.875rem] border border-sd-border bg-sd-panel px-3.5 py-2.5">
            <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-sd-muted">{i === 0 ? "Before" : "After"}</dt>
            <dd className="mt-0.5 font-semibold text-sd-title">{s.title}</dd>
            <dd className="text-xs text-sd-muted">{s.detail}</dd>
          </div>
        ))}
      </dl>
      {missing ? (
        <p role="status" className="rounded-[0.75rem] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[0.8125rem] text-amber-800">
          {missing}
        </p>
      ) : null}

      <nav aria-label="Comparison" className="flex flex-wrap gap-2 border-b border-sd-border pb-2 text-[0.8125rem]">
        {tabs.map(([key, label, count]) => (
          <Link key={key} href={link({ tab: key === "configuration" ? null : key })} aria-current={tab === key ? "page" : undefined} className={pill(tab === key)}>
            {label}
            {count !== null ? ` (${count})` : ""}
          </Link>
        ))}
      </nav>

      {tab === "configuration" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[0.8125rem]">
            <p className="text-sd-muted" data-item="changed-count">
              {changed === 0 ? "No field changed." : changed === 1 ? "1 field changed." : `${changed} fields changed.`}
            </p>
            <nav aria-label="Fields" className="flex gap-1">
              <Link href={link({ fields: null })} aria-current={modifiedOnly ? undefined : "page"} className={pill(!modifiedOnly)}>
                All fields
              </Link>
              <Link href={link({ fields: "modified" })} aria-current={modifiedOnly ? "page" : undefined} className={pill(modifiedOnly)}>
                Modified fields
              </Link>
            </nav>
          </div>
          <Table head={["Field", leftSide.title, rightSide.title]} empty={modifiedOnly ? "No field changed." : "No fields captured."}>
            {[...new Set(shownRows.map((x) => x.section))].map((section) => (
              <Fragment key={section}>
                <tr className="bg-sd-panel">
                  <th colSpan={3} scope="colgroup" className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-[0.06em] text-sd-muted">
                    {section}
                  </th>
                </tr>
                {shownRows
                  .filter((x) => x.section === section)
                  .map((x) => (
                    <tr key={x.key} data-changed={x.changed ? "true" : undefined} className={x.changed ? "bg-amber-50/60" : undefined}>
                      <th scope="row" className="px-4 py-3 text-left align-top font-medium text-sd-text">
                        {x.label}
                        {x.changed ? (
                          <span className="ml-2 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-px text-[0.6875rem] font-semibold text-amber-800">Changed</span>
                        ) : null}
                      </th>
                      <Td className="whitespace-pre-wrap">{x.before || <span className="text-slate-400">—</span>}</Td>
                      <Td className="whitespace-pre-wrap">{x.after || <span className="text-slate-400">—</span>}</Td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </Table>
        </div>
      ) : (
        <RelationshipTable rels={tab === "added" ? added : removed} empty={tab === "added" ? "No relationships were added." : "No relationships were removed."} />
      )}
      {hiddenRels > 0 ? <p className="text-xs text-sd-muted">Relationships with CIs outside your access are left out.</p> : null}
    </RecordScreen>
  );
}

async function RelationshipTable({ rels, empty }: { rels: SnapRel[]; empty: string }) {
  const live = new Set((await db.ci.findMany({ where: { id: { in: rels.map((x) => x.otherId) }, isDeleted: false }, select: { id: true } })).map((c) => c.id));
  return (
    <Table head={["This CI…", "CI"]} empty={empty}>
      {rels.map((x) => (
        <tr key={x.key}>
          <Td>{x.label}</Td>
          <Td>
            {live.has(x.otherId) ? (
              <Link href={`/cmdb/${x.otherId}`} className="text-indigo-700 hover:underline">
                {x.otherName}
              </Link>
            ) : (
              <>
                {x.otherName} <span className="text-xs text-sd-muted">(deleted)</span>
              </>
            )}
          </Td>
        </tr>
      ))}
    </Table>
  );
}
