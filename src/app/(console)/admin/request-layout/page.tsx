import { ConfirmButton } from "@/components/action-form";
import { RequestLayoutForm } from "@/components/request-layout-form";
import { Checkbox, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { DEFAULT_REQUEST_LAYOUT, parseRequestLayout } from "@/lib/request-layout";
import { getSetting } from "@/lib/settings";
import { resetOrgRequestLayoutAction, saveOrgRequestLayoutAction } from "./actions";

export default async function RequestLayoutAdminPage() {
  await requireAdmin("admin.helpdesk");
  const org = await getSetting("requestLayout");
  const layout = parseRequestLayout(org.layout) ?? DEFAULT_REQUEST_LAYOUT;
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Request details page"
        description="How technicians see a request: the order of its tabs and which go under More, the Details tab's blocks and the side panel. The properties inside the panel keep their order."
        actions={org.layout ? <ConfirmButton action={resetOrgRequestLayoutAction} label="Back to the standard layout" variant="secondary" confirm="Use the standard layout again?" /> : null}
      />
      <RequestLayoutForm layout={layout} action={saveOrgRequestLayoutAction} submitLabel="Save layout">
        <Checkbox name="allowPersonal" label="Allow technicians to edit their layout" defaultChecked={org.allowPersonal} />
      </RequestLayoutForm>
    </div>
  );
}
