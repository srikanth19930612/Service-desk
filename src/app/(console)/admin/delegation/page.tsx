import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ORG_LEVEL_LABEL } from "@/lib/org-roles";
import { backupChoices, currentBackups } from "@/lib/requests/request-backup";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { addBackupAction, endBackupAction, saveDelegationSettings } from "./actions";

/** Phase 257: Setup > Automation > Delegation, the reference's Delegation settings for approvals. */
export default async function DelegationSettingsPage() {
  await requireAdmin("admin.automation");
  const now = new Date();
  const [rules, running, backups, technicians, roles] = await Promise.all([
    getSetting("delegation"),
    db.approvalDelegation.count({ where: { startsAt: { lte: now }, endsAt: { gt: now } } }),
    currentBackups(undefined, now),
    backupChoices(),
    // A technician-group role has no holder for a person (only for a request's group), so it is not offered.
    db.orgRole.findMany({ where: { isActive: true, level: { not: "GROUP" } }, orderBy: { name: "asc" }, select: { id: true, name: true, level: true } }),
  ]);
  const people = technicians.map((t) => ({ value: t.id, label: t.name }));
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
        {/* Phase 260: the reference's Delegate Approvals. */}
        <fieldset className="space-y-2 rounded-md border border-slate-200 p-3 text-[0.8667rem] text-slate-700">
          <legend className="px-1 text-sm font-medium text-slate-700">Approvals of an approver on leave</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="approvals" value="none" defaultChecked={rules.approvals === "none"} /> Take no action
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <input type="radio" name="approvals" value="orgRole" defaultChecked={rules.approvals === "orgRole"} /> To organization role
            </label>
            <Select name="approvalsRoleId" aria-label="Organization role" defaultValue={rules.approvalsRoleId ?? ""} options={roles.map((r) => ({ value: r.id, label: `${r.name} (${ORG_LEVEL_LABEL[r.level]})` }))} placeholder="— Choose a role —" className="w-72" />
          </div>
          <FieldError name="approvalsRoleId" />
          <p className="text-xs text-slate-500">
            While an approver is on leave and has not delegated their approvals themself, the holder of this role for the approver&apos;s own site or department decides them for them, sees them among their approvals and is told of new ones. An approver&apos;s own delegation always comes first.
          </p>
        </fieldset>
        {/* Phase 261: the reference's "Enable ad-hoc delegations for approvals". */}
        <Checkbox name="adHoc" label="Enable ad-hoc delegations for approvals" defaultChecked={rules.adHoc} />
        <p className="pl-6 text-xs text-slate-500">
          An approver can hand one pending request approval to someone else from My approvals, who decides it on their behalf, and can take it back at any time. Off: those delegations count for nothing.
        </p>
        <Checkbox name="technicians" label="Technicians can set up delegation" defaultChecked={rules.technicians} />
        <Checkbox name="requesters" label="Requesters can set up delegation" defaultChecked={rules.requesters} />
        <p className="pl-6 text-xs text-slate-500">Delegations already set up keep running until they end.</p>
        <Checkbox name="originalApproverActs" label="Allow the original approver to act on delegated approvals" defaultChecked={rules.originalApproverActs} />
        <p className="pl-6 text-xs text-slate-500">Off: while a delegate who can sign in covers, only the delegate decides. If the delegate can no longer sign in, the approver decides again.</p>
      </ActionForm>
      {/* Phase 259: the reference's user-specific delegation for requests. */}
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Backup technicians</h2>
        <p className="text-[0.8125rem] text-slate-600">
          While a technician is away, requests given to them go to their backup instead, whatever the choice above (by its created date, due date or assignment time), as long as delegation is enabled. Their open requests already inside the period are handed over when it is set. Technicians can set their own in My account when allowed above.
        </p>
        <Table head={["Technician", "Backup", "From", "Until", ""]} empty="No backups set.">
          {backups.map((b) => (
            <tr key={b.id}>
              <Td>{b.technician.name}</Td>
              <Td>{b.backup.name}</Td>
              <Td>{formatDateTime(b.startsAt)}</Td>
              <Td>{formatDateTime(b.endsAt)}</Td>
              <Td className="text-right">
                <ConfirmButton action={endBackupAction.bind(null, b.id)} label={b.startsAt > now ? "Remove" : "End now"} variant="ghost" />
              </Td>
            </tr>
          ))}
        </Table>
        {rules.enabled ? (
          <ActionForm action={addBackupAction} submitLabel="Set backup" className="grid gap-3 sm:grid-cols-2">
            <Field label="Technician" name="technicianId" id="backup-for">
              <Select id="backup-for" name="technicianId" options={people} placeholder="— Choose —" />
              <FieldError name="technicianId" />
            </Field>
            <Field label="Backup technician" name="backupId" id="backup-who">
              <Select id="backup-who" name="backupId" options={people} placeholder="— Choose —" />
              <FieldError name="backupId" />
            </Field>
            <Field label="From" name="startsAt" id="backup-from">
              <Input id="backup-from" name="startsAt" type="datetime-local" />
              <FieldError name="startsAt" />
            </Field>
            <Field label="Until" name="endsAt" id="backup-until">
              <Input id="backup-until" name="endsAt" type="datetime-local" />
              <FieldError name="endsAt" />
            </Field>
            <Field label="Reason (optional)" name="reason" id="backup-reason">
              <Input id="backup-reason" name="reason" maxLength={200} />
            </Field>
          </ActionForm>
        ) : (
          <p className="text-sm text-amber-800">Delegation is turned off, so no backup can be set.</p>
        )}
      </Card>
    </div>
  );
}
