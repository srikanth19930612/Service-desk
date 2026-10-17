import { requireAdmin } from "@/lib/auth/session";
import { RELEASE_NOTIFY_OPTIONS, RELEASE_STAGES } from "@/lib/releases/stages";
import { StageStatusAdmin } from "../change-admin/stage-status-admin";

export default async function ReleaseStatusesPage() {
  await requireAdmin("admin.helpdesk");
  return <StageStatusAdmin module="RELEASE" title="Release stages and statuses" stages={RELEASE_STAGES} roles={RELEASE_NOTIFY_OPTIONS} />;
}
