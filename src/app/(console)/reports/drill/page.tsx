import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { decodeConfig } from "@/lib/reports/config";
import { resolveDataset } from "@/lib/reports/datasets";
import { EMPTY, runReport } from "@/lib/reports/run";
import { getSetting } from "@/lib/settings";
import { ReportView } from "../report-view";

/** The records behind one row (or matrix cell) of a report, with the report's own filters and scope. */
export default async function ReportDrillPage({ searchParams }: PageProps<"/reports/drill">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const raw = (await searchParams).c;
  const config = decodeConfig(typeof raw === "string" ? raw : null);
  if (!config || !config.drill.length) notFound();
  const [outcome, ds, { emptyValue }] = await Promise.all([runReport(config, user), resolveDataset(config.dataset), getSetting("reports")]);
  // Names of the values drilled into, for the heading.
  const parts = await Promise.all(
    config.drill.map(async (d) => {
      const g = ds?.groups.find((x) => x.key === d.group);
      if (!g) return d.key;
      const labels = g.labels ? await g.labels([d.key]) : new Map<string, string>();
      // An empty value reads as in the report's row (Report settings), else the group's own word.
      return `${g.label}: ${d.key === EMPTY ? emptyValue || (g.empty ?? "None") : (labels.get(d.key) ?? d.key)}`;
    }),
  );
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/reports", label: "Reports" }} title={`${ds?.label ?? "Records"}: ${parts.join(", ")}`} description="The records counted in that row of the report, with the report's period and filters." />
      <ReportView outcome={outcome} config={config} />
    </div>
  );
}
