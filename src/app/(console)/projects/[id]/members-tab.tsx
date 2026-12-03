// Phase 185: a project's Members tab, as the reference has it: Name, Role, Email and User Status,
// Delete, Assign project role and Assign user status on the selected members, and the form that
// adds a member or changes one's role. An inactive member is on the bench (see setMemberStatus).
import { ChevronDown } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, Card, cx, Field, listToolButton, Select, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { MEMBER_STATUSES, memberStatusLabel } from "@/lib/projects/member-list";
import { NOBODY } from "@/lib/projects/task-list";
import { memberAction, removeMemberAction } from "../actions";
import { bulkMemberAction } from "../member-actions";

const FORM = "member-bulk";
const menuSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export type MemberRow = { userId: string; isActive: boolean; user: { name: string; email: string }; role: { id: string; name: string } };

export function MembersTab({
  projectId,
  members,
  managerId,
  managesPeople,
  roleOpts,
  defaultRole,
}: {
  projectId: string;
  /** In the tab's order: by role, then name. */
  members: MemberRow[];
  managerId: string | null;
  managesPeople: boolean;
  roleOpts: { value: string; label: string }[];
  defaultRole: string | null;
}) {
  // Phase 323: who can take over work (active members only own tasks and milestones).
  const active = members.filter((m) => m.isActive);
  return (
    <div className="space-y-3">
      {managesPeople ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" form={FORM} name="op" value="delete" aria-label="Delete selected members" className={listToolButton}>
            Delete
          </button>
          <details className="relative">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>
              Assign project role
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
              {/* Labelled apart from the add form's Role. */}
              <label htmlFor="member-new-role" className="block text-[0.8rem] text-sd-muted">
                Give them
              </label>
              <select id="member-new-role" form={FORM} name="newRoleId" defaultValue={roleOpts[0]?.value ?? ""} className={menuSelect}>
                {roleOpts.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <button type="submit" form={FORM} name="op" value="role" aria-label="Give the selected members this project role" className={listToolButton}>
                Assign
              </button>
            </div>
          </details>
          <details className="relative">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>
              Assign user status
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
              <label htmlFor="member-new-status" className="block text-[0.8rem] text-sd-muted">
                New user status
              </label>
              <select id="member-new-status" form={FORM} name="newStatus" defaultValue="inactive" className={menuSelect}>
                {MEMBER_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button type="submit" form={FORM} name="op" value="status" aria-label="Set the user status of the selected members" className={listToolButton}>
                Set
              </button>
              <p className="text-[0.75rem] text-sd-muted">Inactive members are on the bench: their project role gives them nothing and they are not offered as owners. Their tasks and milestones can go to others.</p>
            </div>
          </details>
          {/* Phase 323: the bench's "their milestones and tasks can be given to other members", in one step. */}
          <details className="relative">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>
              Hand over work
              <ChevronDown className="h-3 w-3" aria-hidden />
            </summary>
            <div className="absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
              <label htmlFor="member-new-owner" className="block text-[0.8rem] text-sd-muted">
                Give their open tasks and milestones to
              </label>
              <select id="member-new-owner" form={FORM} name="newOwner" defaultValue={active[0]?.userId ?? NOBODY} className={menuSelect}>
                {active.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user.name}
                  </option>
                ))}
                <option value={NOBODY}>Nobody (unassigned)</option>
              </select>
              <button type="submit" form={FORM} name="op" value="handover" aria-label="Hand over the selected members' open tasks and milestones" className={listToolButton}>
                Hand over
              </button>
              <p className="text-[0.75rem] text-sd-muted">Tasks not completed or canceled, and milestones not closed. Each goes as Assign owner on the Tasks and Milestones tabs.</p>
            </div>
          </details>
        </div>
      ) : null}
      {managesPeople ? <BulkForm id={FORM} action={bulkMemberAction.bind(null, projectId)} confirm={{ delete: "Remove the selected members from the project? Their tasks and milestones keep their owner." }} /> : null}

      <Table flush head={[managesPeople ? <SelectAll key="s" name="ids" form={FORM} label="Select all members" /> : "", "Name", "Role", "Email", "User status", ""]} empty="No members yet.">
        {members.map((m) => (
          <tr key={m.userId}>
            <Td className="w-[1%]">
              {managesPeople ? <input type="checkbox" form={FORM} name="ids" value={m.userId} aria-label={`Select ${m.user.name}`} className="h-4 w-4 accent-indigo-600" /> : null}
            </Td>
            <Td className="font-medium text-slate-900">
              {m.user.name}
              {m.userId === managerId ? <span className="ml-2 text-xs font-normal text-sd-muted">Project manager</span> : null}
            </Td>
            <Td>{m.role.name}</Td>
            <Td className="text-slate-600">{m.user.email}</Td>
            <Td>
              <Badge color={m.isActive ? "#0ca30c" : "#94a3b8"}>{memberStatusLabel(m.isActive)}</Badge>
            </Td>
            <Td className="text-right">{managesPeople && m.userId !== managerId ? <ConfirmButton action={removeMemberAction.bind(null, projectId, m.userId)} label="Remove" variant="ghost" ariaLabel={`Remove ${m.user.name}`} /> : null}</Td>
          </tr>
        ))}
      </Table>

      {managesPeople ? (
        <Card className="p-4">
          <ActionForm action={memberAction.bind(null, projectId)} submitLabel="Add or change member" className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className="block text-sm font-medium text-slate-700">Person</span>
              <UserPicker name="userId" label="Person" />
              <FieldError name="userId" />
            </div>
            <Field label="Role" name="roleId" id="member-role" hint="What the role allows is set in Setup > Project management > Project roles.">
              <Select name="roleId" id="member-role" options={roleOpts} defaultValue={defaultRole ?? ""} />
              <FieldError name="roleId" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
