import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { availableDatasets, DATASETS, withCustomFields } from "@/lib/reports/datasets";
import { configFromParams } from "@/lib/reports/params";
import { runReport } from "@/lib/reports/run";
import { Builder } from "../builder";
import { ReportView } from "../report-view";
import { SaveReportForm } from "../save-form";

export default async function NewReportPage({ searchParams }: PageProps<"/reports/new">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const datasets = availableDatasets(user);
  const dsKey = typeof sp.dataset === "string" ? sp.dataset : "";
  const found = datasets.find((d) => d.key === dsKey);
  // The builder offers additional request fields too.
  const dataset = found ? await withCustomFields(found) : null;
  // A report only runs once the form has been submitted with a type.
  const config = dataset && sp.type ? configFromParams(sp) : null;
  const outcome = config ? await runReport(config, user) : null;
  const editing = typeof sp.edit === "string" ? sp.edit : null;

  return (
    <div className="space-y-4">
      <Link href="/reports" className="text-sm text-indigo-700 hover:underline">
        ← Reports
      </Link>
      <PageHeader title="Build a report" description={dataset ? DATASETS[dataset.key].description : "Choose the data to report on."} />
      <Builder datasets={datasets} dataset={dataset} config={config} />
      {config && outcome ? (
        <>
          <ReportView outcome={outcome} config={config} />
          {outcome.ok && can(user, "reports", "create") ? <SaveReportForm id={null} config={config} submitLabel={editing ? "Save as new report" : "Save report"} /> : null}
        </>
      ) : null}
    </div>
  );
}
