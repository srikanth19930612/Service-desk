import Link from "next/link";
import { notFound } from "next/navigation";
import { BackButton, ModuleIcon, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import type { CapturedCi } from "@/lib/cmdb/baseline-diff";
import { baselineConfigWhereFor, compareVersions } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { parseVersion } from "../../load";

const heading = "text-[0.9375rem] font-bold text-sd-title";

/** Two baselines of a configuration, CI by CI: added, removed and changed since the earlier one. */
export default async function CompareBaselinesPage({ params, searchParams }: PageProps<"/cmdb/baselines/[id]/compare">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const where = baselineConfigWhereFor(user);
  const config = where
    ? await db.baselineConfiguration.findFirst({
        where: { AND: [where, { id }] },
        select: { id: true, name: true, baselines: { orderBy: { version: "desc" }, select: { id: true, version: true, name: true, createdAt: true } } },
      })
    : null;
  if (!config) notFound();
  // Both versions must be this configuration's own.
  const pick = (raw: unknown) => {
    const v = parseVersion(raw);
    return v ? config.baselines.find((b) => b.version === v) : undefined;
  };
  const a = pick(sp.a);
  const b = pick(sp.b);
  const [before, after] = a && b ? (a.version <= b.version ? [a, b] : [b, a]) : [undefined, undefined];
  const result = before && after && before.version !== after.version ? await compareVersions(user, before, after) : null;
  const ciLink = (c: CapturedCi) =>
    result?.deleted.has(c.ciId) ? (
      <>
        <span className="font-semibold text-sd-title">{c.name}</span>{" "}
        <Badge color="#b91c1c">Deleted since</Badge>
      </>
    ) : (
      <Link href={`/cmdb/${c.ciId}`} className="font-semibold text-sd-title hover:text-indigo-700">
        {c.name}
      </Link>
    );
  const versionSelect = (name: string, value?: number) => (
    <select name={name} defaultValue={value ? String(value) : undefined} className="mt-1 block h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-2 text-sd-title">
      {config.baselines.map((x) => (
        <option key={x.id} value={x.version}>
          Version {x.version} · {x.name}
        </option>
      ))}
    </select>
  );

  return (
    <RecordScreen
      actions={<BackButton href={`/cmdb/baselines/${id}`} label={config.name} />}
      icon={<ModuleIcon module="ci" size="lg" />}
      title="Compare baselines"
      meta={
        <Link href={`/cmdb/baselines/${id}`} className="text-indigo-700 hover:underline">
          {config.name}
        </Link>
      }
    >
      <form method="get" aria-label="Pick two baselines" className="flex flex-wrap items-end gap-3 text-[0.8125rem]">
        <label className="block font-semibold text-sd-text">
          Compare
          {versionSelect("a", before?.version ?? config.baselines[1]?.version)}
        </label>
        <label className="block font-semibold text-sd-text">
          with
          {versionSelect("b", after?.version ?? config.baselines[0]?.version)}
        </label>
        <button type="submit" className="h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-3 font-semibold text-sd-text hover:bg-slate-50">
          Compare
        </button>
      </form>

      {!result || !before || !after ? (
        <p role="status" className="rounded-[0.75rem] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[0.8125rem] text-amber-800">
          {config.baselines.length < 2 ? "This configuration needs two baselines to compare." : "Select two different baselines to compare."}
        </p>
      ) : (
        <>
          <p className="text-[0.8125rem] text-sd-text">
            From <strong>Version {before.version} · {before.name}</strong> ({formatDateTime(before.createdAt)}) to <strong>Version {after.version} · {after.name}</strong> ({formatDateTime(after.createdAt)}).
          </p>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-item="summary">
            {(
              [
                ["changed", "Changed CIs", result.changed.length],
                ["added", "Added CIs", result.added.length],
                ["removed", "Removed CIs", result.removed.length],
                ["unchanged", "Unchanged CIs", result.unchanged],
              ] as const
            ).map(([key, label, n]) => (
              <div key={key} className="rounded-[0.875rem] border border-sd-border bg-sd-panel px-3.5 py-2.5">
                <dt className="text-xs text-sd-muted">{label}</dt>
                <dd className="text-[1.25rem] font-bold tabular-nums text-sd-title" data-count={key}>
                  {n}
                </dd>
              </div>
            ))}
          </dl>
          {result.hidden ? <p className="text-xs text-sd-muted">CIs outside your access are not counted or listed.</p> : null}

          <section className="space-y-2" aria-labelledby="changed-heading">
            <h2 id="changed-heading" className={heading}>
              Changed CIs
            </h2>
            <Table head={["CI", "CI type", "Fields changed", "Relationships added", "Relationships removed", <span key="c" className="sr-only">Compare</span>]} empty="No CI changed.">
              {result.changed.map((c) => (
                <tr key={c.ci.ciId}>
                  <Td>{ciLink(c.ci)}</Td>
                  <Td>{c.ci.typeName}</Td>
                  <Td className="tabular-nums">{c.fields}</Td>
                  <Td className="tabular-nums">{c.added}</Td>
                  <Td className="tabular-nums">{c.removed}</Td>
                  <Td className="text-right">
                    <Link href={`/cmdb/baselines/${id}/versions/${before.version}/cis/${c.ci.ciId}?with=${after.version}`} className="text-indigo-700 hover:underline" aria-label={`Compare ${c.ci.name}`}>
                      Compare
                    </Link>
                  </Td>
                </tr>
              ))}
            </Table>
          </section>
          <section className="space-y-2" aria-labelledby="added-heading">
            <h2 id="added-heading" className={heading}>
              Added CIs
            </h2>
            <p className="text-xs text-sd-muted">In version {after.version} but not in version {before.version}.</p>
            <Table head={["CI", "CI type"]} empty="No CI was added.">
              {result.added.map((c) => (
                <tr key={c.ciId}>
                  <Td>{ciLink(c)}</Td>
                  <Td>{c.typeName}</Td>
                </tr>
              ))}
            </Table>
          </section>
          <section className="space-y-2" aria-labelledby="removed-heading">
            <h2 id="removed-heading" className={heading}>
              Removed CIs
            </h2>
            <p className="text-xs text-sd-muted">In version {before.version} but not in version {after.version}: deleted, or no longer matching the configuration.</p>
            <Table head={["CI", "CI type"]} empty="No CI was removed.">
              {result.removed.map((c) => (
                <tr key={c.ciId}>
                  <Td>{ciLink(c)}</Td>
                  <Td>{c.typeName}</Td>
                </tr>
              ))}
            </Table>
          </section>
        </>
      )}
    </RecordScreen>
  );
}
