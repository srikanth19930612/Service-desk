import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { decodeConfig } from "@/lib/reports/config";
import { resolveDataset } from "@/lib/reports/datasets";
import { EMPTY, runReport } from "@/lib/reports/run";
import { ReportView } from "../report-view";

/** The records behind one row (or matrix cell) of a report, with the report's own filters and scope. */
export default async function ReportDrillPage({ searchParams }: PageProps<"/reports/drill">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const raw = (await searchParams).c;
  const config = decodeConfig(typeof raw === "string" ? raw : null);
  if (!config || !config.drill.length) notFound();
  const [outcome, ds] = await Promise.all([runReport(config, user), resolveDataset(config.dataset)]);
  // Names of the values drilled into, for the heading.
  const parts = await Promise.all(
    config.drill.map(async (d) => {
      const g = ds?.groups.find((x) => x.key === d.group);
      if (!g) return d.key;
      const labels = g.labels ? await g.labels([d.key]) : new Map<string, string>();
      return `${g.label}: ${d.key === EMPTY ? (g.empty ?? "None") : (labels.get(d.key) ?? d.key)}`;
    }),
  );
  return (
    <div className="space-y-4">
      <Link href="/reports" className="text-sm text-indigo-700 hover:underline">
        ← Reports
      </Link>
      <PageHeader title={`${ds?.label ?? "Records"}: ${parts.join(", ")}`} description="The records counted in that row of the report, with the report's period and filters." />
      <ReportView outcome={outcome} config={config} />
    </div>
  );
}
