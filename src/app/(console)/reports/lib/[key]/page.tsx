import { notFound, redirect } from "next/navigation";
import { ButtonLink, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { libraryReport } from "@/lib/reports/library";
import { paramsFromConfig } from "@/lib/reports/params";
import { runReport } from "@/lib/reports/run";
import { ReportView } from "../../report-view";

export default async function LibraryReportPage({ params }: PageProps<"/reports/lib/[key]">) {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const lib = libraryReport((await params).key);
  if (!lib) notFound();
  const outcome = await runReport(lib.config, user);
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: "/reports", label: "Reports" }}
        title={lib.name}
        description={lib.description}
        actions={
          <ButtonLink href={`/reports/new?${paramsFromConfig(lib.config)}`} variant="secondary">
            Customise
          </ButtonLink>
        }
      />
      <ReportView outcome={outcome} config={lib.config} title={lib.name} />
    </div>
  );
}
