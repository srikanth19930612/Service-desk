import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { resetTwoFactor, saveUser, sendInvite } from "../actions";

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
  // Opened from the console's Requesters tab: back there, not to Setup.
  const back = sp.from === "requesters" && userType === "REQUESTER" ? "/requesters" : `/admin/users?type=${userType}`;

  return (
    <div>
      <PageHeader back={{ href: back, label: userType === "TECHNICIAN" ? "Technicians" : "Requesters" }}
        title={isNew ? `New ${userType === "TECHNICIAN" ? "technician" : "requester"}` : user!.name}
        description={user ? (user.totpSecret ? `${user.email} · Two-factor sign-in is on` : user.email) : undefined}
        actions={
          user ? (
            <>
              <ConfirmButton
                action={sendInvite.bind(null, user.id)}
                label={user.passwordHash ? "Send password reset" : "Resend invite"}
              />
              {/* Phase 164: for someone who lost their phone and their recovery codes. */}
              {user.totpSecret ? (
                <ConfirmButton
                  action={resetTwoFactor.bind(null, user.id)}
                  label="Reset two-factor sign-in"
                  confirm={`Turn off two-factor sign-in for ${user.name} and sign them out everywhere? Do this only once you are sure who asked.`}
                />
              ) : null}
            </>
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
          <Field label="First name" name="firstName">
            <Input name="firstName" defaultValue={user?.firstName ?? undefined} maxLength={100} />
          </Field>
          <Field label="Last name" name="lastName">
            <Input name="lastName" defaultValue={user?.lastName ?? undefined} maxLength={100} />
          </Field>
          <Field label="Description" name="description">
            <Input name="description" defaultValue={user?.description ?? undefined} maxLength={2000} />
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

        {userType === "TECHNICIAN" ? (
          <Field label="Cost per hour" name="costPerHour" hint="Gives logged time a cost. Leave empty for none.">
            <Input name="costPerHour" inputMode="decimal" defaultValue={user?.costPerHour != null ? String(user.costPerHour) : ""} className="w-40" />
            <FieldError name="costPerHour" />
          </Field>
        ) : null}
        {userType === "TECHNICIAN" ? (
          <fieldset className="space-y-1.5 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Purchase order approval limit</legend>
            <p className="text-xs text-slate-500">The order total up to which they may approve, when the approver limit is on (Purchase default values).</p>
            <div className="flex flex-wrap items-center gap-4 text-[0.8667rem] text-slate-700">
              <label className="flex items-center gap-1.5">
                <input type="radio" name="poApprovalLimitKind" value="UNLIMITED" defaultChecked={user?.poApprovalLimit == null} /> Unlimited
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="poApprovalLimitKind" value="LIMITED" defaultChecked={user?.poApprovalLimit != null} /> Up to
              </label>
              <Input name="poApprovalLimit" inputMode="decimal" aria-label="Approval limit amount" defaultValue={user?.poApprovalLimit != null ? String(user.poApprovalLimit) : ""} className="w-40" />
            </div>
            <FieldError name="poApprovalLimit" />
          </fieldset>
        ) : null}
        {userType === "TECHNICIAN" ? (
          <Field label="SMS mail ID" name="smsEmail" hint="The address the carrier turns into a text message.">
            <Input name="smsEmail" type="email" defaultValue={user?.smsEmail ?? ""} className="w-80" />
            <FieldError name="smsEmail" />
          </Field>
        ) : null}
        <RecordFieldInputs defs={await recordFieldDefs("USER")} values={user?.customFields ?? {}} />
        <div className="space-y-2">
          <Checkbox name="isActive" label="Active" defaultChecked={user?.isActive ?? true} />
          <Checkbox name="loginEnabled" label="Can sign in" defaultChecked={user?.loginEnabled ?? true} />
          <Checkbox name="isVip" label="VIP user" defaultChecked={user?.isVip ?? false} />
          {userType === "REQUESTER" ? <Checkbox name="seesReporteeRequests" label="Can also see their direct reports' requests" defaultChecked={user?.seesReporteeRequests ?? false} /> : null}
          {isNew ? <Checkbox name="sendInvite" label="Email an invitation to set a password" defaultChecked /> : null}
        </div>
      </ActionForm>
    </div>
  );
}
