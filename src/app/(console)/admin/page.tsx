import { ConfirmButton } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { removeSampleDataAction } from "./actions";
import { AdminHome } from "./admin-home";
import { ADMIN_SECTIONS } from "./nav";

export default async function AdminHomePage() {
  const user = await requireUser();
  const groups = ADMIN_SECTIONS.filter((s) => can(user, s.module, "manage")).map((s) => ({ title: s.title, links: s.links.map((l) => ({ href: l.href, label: l.label })) }));
  const sample = await getSetting("sampleData");
  return (
    <div>
      <PageHeader
        title="Admin"
        description="Configure the service desk."
        actions={
          sample.loadedAt && can(user, "admin.data", "manage") ? (
            <ConfirmButton action={removeSampleDataAction} label="Remove sample data" variant="secondary" confirm="Remove every sample record, person and asset the sample data loaded?" />
          ) : null
        }
      />
      <AdminHome groups={groups} />
    </div>
  );
}
