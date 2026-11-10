import { requireAdmin } from "@/lib/auth/session";
import { RELEASE_STAGES } from "@/lib/releases/stages";
import { notifyRoleOptions } from "@/lib/stage-roles";
import { StageStatusAdmin } from "../change-admin/stage-status-admin";

export default async function ReleaseStatusesPage() {
  await requireAdmin("admin.helpdesk");
  return <StageStatusAdmin module="RELEASE" title="Release stages and statuses" stages={RELEASE_STAGES} roles={await notifyRoleOptions("RELEASE")} />;
}
