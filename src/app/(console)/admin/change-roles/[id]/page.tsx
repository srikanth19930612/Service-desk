import { requireAdmin } from "@/lib/auth/session";
import { StageRoleForm } from "../../stage-roles/stage-role-admin";

export default async function ChangeRolePage({ params }: PageProps<"/admin/change-roles/[id]">) {
  await requireAdmin("admin.helpdesk");
  return <StageRoleForm module="CHANGE" id={(await params).id} />;
}
