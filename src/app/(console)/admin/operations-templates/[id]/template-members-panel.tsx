// Phase 186: a project template's Members, as the reference has them: Name, Role and Email, Delete
// and Assign Project Role on the selected members, and the form that adds a member or changes
// one's role. Each project made from the template starts with these people in these roles.
import { ChevronDown } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Card, cx, Field, listToolButton, Select, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { bulkTemplateMemberAction, removeTemplateMemberAction, templateMemberAction } from "../actions";

const FORM = "template-member-bulk";
const menuSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

export type TemplateMemberRow = { userId: string; user: { name: string; email: string; isActive: boolean }; role: { id: string; name: string; isActive: boolean } };

export function TemplateMembersPanel({
  templateId,
  members,
  roleOpts,
  defaultRole,
}: {
  templateId: string;
  members: TemplateMemberRow[];
  roleOpts: { value: string; label: string }[];
  defaultRole: string | null;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" form={FORM} name="op" value="delete" aria-label="Delete selected template members" className={listToolButton}>
          Delete
        </button>
        <details className="relative">
          <summary className={cx(listToolButton, "cursor-pointer list-none")}>
            Assign project role
            <ChevronDown className="h-3 w-3" aria-hidden />
          </summary>
          <div className="absolute left-0 top-full z-30 mt-1 w-64 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
            <label htmlFor="template-member-new-role" className="block text-[0.8rem] text-sd-muted">
              Give them
            </label>
            <select id="template-member-new-role" form={FORM} name="newRoleId" defaultValue={roleOpts[0]?.value ?? ""} className={menuSelect}>
              {roleOpts.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <button type="submit" form={FORM} name="op" value="role" aria-label="Give the selected template members this project role" className={listToolButton}>
              Assign
            </button>
          </div>
        </details>
      </div>
      <BulkForm id={FORM} action={bulkTemplateMemberAction.bind(null, templateId)} confirm={{ delete: "Remove the selected members from the template? The template's tasks they own lose their owner." }} />

      <Table flush head={[<SelectAll key="s" name="ids" form={FORM} label="Select all template members" />, "Name", "Role", "Email", ""]} empty="No members yet: projects made from this template start with their manager only.">
        {members.map((m) => (
          <tr key={m.userId}>
            <Td className="w-[1%]">
              <input type="checkbox" form={FORM} name="ids" value={m.userId} aria-label={`Select ${m.user.name}`} className="h-4 w-4 accent-indigo-600" />
            </Td>
            <Td className="font-medium text-slate-900">
              {m.user.name}
              {!m.user.isActive ? <span className="ml-2 text-xs font-normal text-sd-muted">(account switched off: left out of new projects)</span> : null}
            </Td>
            <Td>
              {m.role.name}
              {!m.role.isActive ? <span className="ml-2 text-xs text-sd-muted">(switched off: new projects give the default role)</span> : null}
            </Td>
            <Td className="text-slate-600">{m.user.email}</Td>
            <Td className="text-right">
              <ConfirmButton action={removeTemplateMemberAction.bind(null, templateId, m.userId)} label="Remove" variant="ghost" ariaLabel={`Remove ${m.user.name} from the template`} />
            </Td>
          </tr>
        ))}
      </Table>

      <Card className="p-4">
        <ActionForm action={templateMemberAction.bind(null, templateId)} submitLabel="Add or change member" className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="block text-sm font-medium text-slate-700">Person</span>
            <UserPicker name="userId" label="Person" />
            <FieldError name="userId" />
          </div>
          <Field label="Role" name="roleId" id="template-member-role" hint="Their project role in each project made from the template.">
            <Select name="roleId" id="template-member-role" options={roleOpts} defaultValue={defaultRole ?? ""} />
            <FieldError name="roleId" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
