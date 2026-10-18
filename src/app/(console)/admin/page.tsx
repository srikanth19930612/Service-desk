import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { AdminHome } from "./admin-home";
import { ADMIN_SECTIONS } from "./nav";

export default async function AdminHomePage() {
  const user = await requireUser();
  const groups = ADMIN_SECTIONS.filter((s) => can(user, s.module, "manage")).map((s) => ({ title: s.title, links: s.links.map((l) => ({ href: l.href, label: l.label })) }));
  return (
    <div>
      <PageHeader title="Admin" description="Configure the service desk." />
      <AdminHome groups={groups} />
    </div>
  );
}
