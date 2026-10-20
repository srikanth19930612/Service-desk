import { requireAdmin } from "@/lib/auth/session";
import { CHANGE_STAGES } from "@/lib/changes/stages";
import { notifyRoleOptions } from "@/lib/stage-roles";
import { StageStatusAdmin } from "../change-admin/stage-status-admin";

export default async function ChangeStatusesPage() {
  await requireAdmin("admin.helpdesk");
  return <StageStatusAdmin module="CHANGE" title="Change stages and statuses" stages={CHANGE_STAGES} roles={await notifyRoleOptions("CHANGE")} />;
}
