import Link from "next/link";
import { redirect } from "next/navigation";
import { ResourceTable } from "@/components/resource-table";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { resourceLoad } from "@/lib/projects/resources";
import { projectWhereFor } from "@/lib/projects/service";

export default async function ProjectResourcesPage() {
  const user = await requireUser();
  if (!projectWhereFor(user, "view")) redirect("/forbidden");
  const rows = await resourceLoad(user);
  return (
    <div className="space-y-4">
      <Link href="/projects" className="text-sm text-indigo-700 hover:underline">
        ← Projects
      </Link>
      <PageHeader
        title="Project resources"
        description="Who carries the open work on planned, active and on-hold projects: open tasks they own, the estimate still to do (by percent complete), overdue tasks and time logged."
      />
      <ResourceTable rows={rows} showProjects />
    </div>
  );
}
