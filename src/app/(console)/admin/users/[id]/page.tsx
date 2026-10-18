import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { saveUser, sendInvite } from "../actions";

export default async function UserEdit({ params, searchParams }: PageProps<"/admin/users/[id]">) {
  await requireAdmin("admin.users");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const [user, sites, departments, roles, groups, managers] = await Promise.all([
    isNew
      ? null
      : db.user.findUnique({ where: { id }, include: { roles: true, technicianGroups: true } }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.department.findMany({ orderBy: { name: "asc" }, include: { site: true } }),
    db.role.findMany({ where: { name: { not: "Requester" } }, orderBy: { name: "asc" } }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, include: { site: true } }),
    db.user.findMany({ where: { isActive: true, NOT: { id } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !user) notFound();
  const userType = user?.userType ?? (sp.type === "REQUESTER" ? "REQUESTER" : "TECHNICIAN");
  const roleIds = new Set(user?.roles.map((r) => r.roleId));
  const groupIds = new Set(user?.technicianGroups.map((g) => g.groupId));
  const back = `/admin/users?type=${userType}`;

  return (
    <div>
      <Link href={back} className="text-sm text-indigo-700 hover:underline">
        ← {userType === "TECHNICIAN" ? "Technicians" : "Requesters"}
      </Link>
      <PageHeader
        title={isNew ? `New ${userType === "TECHNICIAN" ? "technician" : "requester"}` : user!.name}
        description={user ? user.email : undefined}
        actions={
          user ? (
            <ConfirmButton
              action={sendInvite.bind(null, user.id)}
              label={user.passwordHash ? "Send password reset" : "Resend invite"}
            />
          ) : null
        }
      />
      <ActionForm action={saveUser.bind(null, isNew ? null : id)} className="max-w-3xl space-y-6">
        <input type="hidden" name="userType" value={userType} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" name="name">
            <Input name="name" defaultValue={user?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Email" name="email">
            <Input name="email" type="email" defaultValue={user?.email} required />
            <FieldError name="email" />
          </Field>
          <Field label="Job title" name="jobTitle">
            <Input name="jobTitle" defaultValue={user?.jobTitle ?? undefined} />
          </Field>
          <Field label="Employee ID" name="employeeId">
            <Input name="employeeId" defaultValue={user?.employeeId ?? undefined} />
          </Field>
          <Field label="Phone" name="phone">
            <Input name="phone" defaultValue={user?.phone ?? undefined} />
          </Field>
          <Field label="Mobile" name="mobile">
            <Input name="mobile" defaultValue={user?.mobile ?? undefined} />
          </Field>
          <Field label="Site" name="siteId">
            <Select name="siteId" options={sites.map((s) => ({ value: s.id, label: s.name }))} placeholder="— None —" defaultValue={user?.siteId ?? ""} />
          </Field>
          <Field label="Department" name="departmentId">
            <Select
              name="departmentId"
              options={departments.map((d) => ({ value: d.id, label: d.site ? `${d.name} (${d.site.name})` : d.name }))}
              placeholder="— None —"
              defaultValue={user?.departmentId ?? ""}
            />
          </Field>
          <Field label="Reports to" name="reportingToId" hint="Used for manager approvals.">
            <Select
              name="reportingToId"
              options={managers.map((m) => ({ value: m.id, label: m.name }))}
              placeholder="— None —"
              defaultValue={user?.reportingToId ?? ""}
            />
            <FieldError name="reportingToId" />
          </Field>
        </div>

        {userType === "TECHNICIAN" ? (
          <div className="grid gap-6 sm:grid-cols-2">
            <fieldset className="rounded-lg border border-slate-200 p-4">
              <legend className="px-1 text-sm font-medium">Roles</legend>
              <div className="space-y-2">
                {roles.map((r) => (
                  <Checkbox key={r.id} name="roleIds" value={r.id} label={r.name} defaultChecked={roleIds.has(r.id) || (isNew && r.name === "Technician")} />
                ))}
              </div>
              <FieldError name="roleIds" />
            </fieldset>
            <fieldset className="rounded-lg border border-slate-200 p-4">
              <legend className="px-1 text-sm font-medium">Technician groups</legend>
              <div className="space-y-2">
                {groups.map((g) => (
                  <Checkbox
                    key={g.id}
                    name="groupIds"
                    value={g.id}
                    label={g.site ? `${g.name} (${g.site.name})` : g.name}
                    defaultChecked={groupIds.has(g.id)}
                  />
                ))}
              </div>
            </fieldset>
          </div>
        ) : null}

        <Field label="Cost per hour (technicians)" name="costPerHour" hint="Gives logged time a cost. Leave empty for none.">
          <Input name="costPerHour" inputMode="decimal" defaultValue={user?.costPerHour != null ? String(user.costPerHour) : ""} className="w-40" />
          <FieldError name="costPerHour" />
        </Field>
        <RecordFieldInputs defs={await recordFieldDefs("USER")} values={user?.customFields ?? {}} />
        <div className="space-y-2">
          <Checkbox name="isActive" label="Active" defaultChecked={user?.isActive ?? true} />
          <Checkbox name="loginEnabled" label="Can sign in" defaultChecked={user?.loginEnabled ?? true} />
          {isNew ? <Checkbox name="sendInvite" label="Email an invitation to set a password" defaultChecked /> : null}
        </div>
      </ActionForm>
    </div>
  );
}
