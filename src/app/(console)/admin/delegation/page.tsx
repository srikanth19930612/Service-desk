import { ActionForm } from "@/components/action-form";
import { Card, Checkbox, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { saveDelegationSettings } from "./actions";

/** Phase 257: Setup > Automation > Delegation, the reference's Delegation settings for approvals. */
export default async function DelegationSettingsPage() {
  await requireAdmin("admin.automation");
  const now = new Date();
  const [rules, running] = await Promise.all([getSetting("delegation"), db.approvalDelegation.count({ where: { startsAt: { lte: now }, endsAt: { gt: now } } })]);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Delegation" description="Approvers hand their request approvals and CAB votes to someone else while they are away, from My account." />
      <Card className="p-4 text-sm text-slate-700">
        {running} {running === 1 ? "delegation runs" : "delegations run"} now.
      </Card>
      <ActionForm action={saveDelegationSettings} className="space-y-3">
        <Checkbox name="enabled" label="Enable delegation" defaultChecked={rules.enabled} />
        <p className="pl-6 text-xs text-slate-500">Off: delegations count for nothing (approvers decide their own approvals), and no new ones can be set up. People can still end theirs.</p>
        {/* Phase 258: the reference's Delegate Request Ownership. */}
        <fieldset className="space-y-2 rounded-md border border-slate-200 p-3 text-[0.8667rem] text-slate-700">
          <legend className="px-1 text-sm font-medium text-slate-700">Requests of a technician on leave</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="requestOwnership" value="none" defaultChecked={rules.requestOwnership === "none"} /> Take no action
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="requestOwnership" value="unassign" defaultChecked={rules.requestOwnership === "unassign"} /> Move to unassigned
          </label>
          <div className="flex flex-wrap items-center gap-4 pt-1" role="radiogroup" aria-label="Based on">
            <span className="text-slate-600">Based on</span>
            {(
              [
                ["created", "Created date"],
                ["due", "Due date"],
                ["assignment", "Assignment time"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-1.5">
                <input type="radio" name="requestBasedOn" value={value} defaultChecked={rules.requestBasedOn === value} /> {label}
              </label>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            A request moves when its technician is on leave at that moment: when it was created, when it is due, or when it is given to them. Leave entered later moves their open requests created or due inside it. Only leave counts (an unavailability type that counts as leave, or none), not meetings or being away.
          </p>
        </fieldset>
        <Checkbox name="technicians" label="Technicians can set up delegation" defaultChecked={rules.technicians} />
        <Checkbox name="requesters" label="Requesters can set up delegation" defaultChecked={rules.requesters} />
        <p className="pl-6 text-xs text-slate-500">Delegations already set up keep running until they end.</p>
        <Checkbox name="originalApproverActs" label="Allow the original approver to act on delegated approvals" defaultChecked={rules.originalApproverActs} />
        <p className="pl-6 text-xs text-slate-500">Off: while a delegate who can sign in covers, only the delegate decides. If the delegate can no longer sign in, the approver decides again.</p>
      </ActionForm>
    </div>
  );
}
