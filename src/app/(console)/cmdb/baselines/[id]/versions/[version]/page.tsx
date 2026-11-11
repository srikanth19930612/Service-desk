import Link from "next/link";
import { notFound } from "next/navigation";
import { BackButton, ModuleIcon, Paging, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { capturedCiWhereFor } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";
import { formatDateTime } from "@/lib/time";
import { loadBaseline } from "../../../load";

const PAGE_SIZE = 50;
const compareLink = "text-indigo-700 hover:underline";

export default async function BaselinePage({ params, searchParams }: PageProps<"/cmdb/baselines/[id]/versions/[version]">) {
  const user = await requireUser();
  const { id, version: rawVersion } = await params;
  const loaded = await loadBaseline(user, id, rawVersion);
  const scope = capturedCiWhereFor(user);
  if (!loaded || !scope) notFound();
  const { config, baseline } = loaded;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const page = pageNumber(sp.page);
  const where = { baselineId: baseline.id, ci: scope, ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}) };
  const [rows, shown, all] = await Promise.all([
    db.baselineCi.findMany({ where, orderBy: { name: "asc" }, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE, select: { ciId: true, name: true, typeName: true, ci: { select: { isDeleted: true } } } }),
    db.baselineCi.count({ where }),
    db.baselineCi.count({ where: { baselineId: baseline.id } }),
  ]);
  const visibleAll = q ? await db.baselineCi.count({ where: { baselineId: baseline.id, ci: scope } }) : shown;
  const versions = config.baselines;
  const latest = versions[0];
  const previous = versions.find((b) => b.version < baseline.version);
  const base = `/cmdb/baselines/${id}/versions/${baseline.version}`;
  const qs = (n: number) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`;

  return (
    <RecordScreen
      actions={<BackButton href={`/cmdb/baselines/${id}`} label={config.name} />}
      icon={<ModuleIcon module="ci" size="lg" />}
      reference={`Version ${baseline.version}`}
      title={baseline.name}
      meta={
        <>
          Taken by {baseline.createdBy?.name ?? "—"} on {formatDateTime(baseline.createdAt)} ·{" "}
          <Link href={`/cmdb/baselines/${id}`} className="ml-1 text-indigo-700 hover:underline">
            {config.name}
          </Link>
        </>
      }
    >
      {baseline.description ? <p className="max-w-3xl whitespace-pre-wrap text-sm text-sd-text">{baseline.description}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <form method="get" role="search" className="flex items-center gap-2">
          <label htmlFor="baseline-q" className="sr-only">
            Search the CIs of this baseline
          </label>
          <input id="baseline-q" name="q" defaultValue={q} placeholder="Search CIs" className="h-[2.125rem] w-56 rounded-[0.625rem] border border-sd-input bg-white px-3 text-[0.8125rem] text-sd-title" />
          <button type="submit" className="h-[2.125rem] rounded-[0.625rem] border border-sd-input bg-white px-3 text-[0.8125rem] font-semibold text-sd-text hover:bg-slate-50">
            Search
          </button>
        </form>
        <Paging total={shown} page={page} size={PAGE_SIZE} hrefFor={qs} />
      </div>
      <Table head={["CI", "CI type", "Compare with"]} empty={q ? "No CIs of this baseline match." : "This baseline has no CIs you can see."}>
        {rows.map((r) => (
          <tr key={r.ciId}>
            <Td>
              {r.ci.isDeleted ? (
                <span className="font-semibold text-sd-title">{r.name}</span>
              ) : (
                <Link href={`/cmdb/${r.ciId}`} className="font-semibold text-sd-title hover:text-indigo-700">
                  {r.name}
                </Link>
              )}
              {r.ci.isDeleted ? (
                <span className="ml-2">
                  <Badge color="#b91c1c">Deleted since</Badge>
                </span>
              ) : null}
            </Td>
            <Td>{r.typeName}</Td>
            <Td>
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                <Link href={`${base}/cis/${r.ciId}`} className={compareLink} aria-label={`Compare ${r.name} with its current values`}>
                  Current values
                </Link>
                {previous ? (
                  <Link href={`${base}/cis/${r.ciId}?with=${previous.version}`} className={compareLink} aria-label={`Compare ${r.name} with the previous version`}>
                    Previous version
                  </Link>
                ) : null}
                {latest.version !== baseline.version ? (
                  <Link href={`${base}/cis/${r.ciId}?with=${latest.version}`} className={compareLink} aria-label={`Compare ${r.name} with the latest version`}>
                    Latest version
                  </Link>
                ) : null}
              </span>
            </Td>
          </tr>
        ))}
      </Table>
      {all > visibleAll ? <p className="text-xs text-sd-muted">{all - visibleAll === 1 ? "1 CI of this baseline is" : `${all - visibleAll} CIs of this baseline are`} outside your access and not listed.</p> : null}
    </RecordScreen>
  );
}
