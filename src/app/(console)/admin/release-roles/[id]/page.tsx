import { requireAdmin } from "@/lib/auth/session";
import { StageRoleForm } from "../../stage-roles/stage-role-admin";

export default async function ReleaseRolePage({ params }: PageProps<"/admin/release-roles/[id]">) {
  await requireAdmin("admin.helpdesk");
  return <StageRoleForm module="RELEASE" id={(await params).id} />;
}
