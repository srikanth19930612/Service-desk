import { requireAdmin } from "@/lib/auth/session";
import { StageRoleList } from "../stage-roles/stage-role-admin";

export default async function ReleaseRolesPage() {
  await requireAdmin("admin.helpdesk");
  return <StageRoleList module="RELEASE" />;
}
