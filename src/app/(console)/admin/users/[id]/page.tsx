import { RecordFieldInputs } from "@/components/record-field-inputs";
import { recordFieldDefs } from "@/lib/record-fields";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { KeptEntries } from "@/components/kept-entries";
import { ButtonLink, Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { userFormGroup } from "@/lib/group-members";
import { movableApprovals } from "@/lib/users/move-approvals";
import { workWithPerson } from "@/lib/users/work-with-person";
import { WorkWithPersonPanel } from "@/components/work-with-person";
import { CHANGE_REQUESTER_ROLE } from "@/lib/permissions";
import { REQUEST_VIEW_SCOPE_KEYS, REQUEST_VIEW_SCOPES, storedViewScope } from "@/lib/portal-view-scope";
import { randomName } from "@/lib/privacy/anonymize";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { BOUNCE_TEXT } from "@/lib/mail/bounce";
import { undeliverable } from "@/lib/mail/undelivered";
import { anonymizePerson } from "../../privacy/actions";
import { moveApprovalsAction, changeToRequesterAction, removeUserPicture, resetTwoFactor, saveUser, sendInvite } from "../actions";
import { Avatar } from "@/components/avatar";
import { avatarSrc } from "@/lib/avatar";

export default async function UserEdit({ params, searchParams }: PageProps<"/admin/users/[id]">) {
  const admin = await requireAdmin("admin.users");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const privacy = await getSetting("privacy");
  const user = isNew ? null : await db.user.findUnique({ where: { id }, include: { roles: { include: { role: { select: { name: true } } } }, technicianGroups: { include: { group: { select: { id: true, name: true, isActive: true } } } } } });
  // Phase 293: the person's own site and manager stay listed (marked) once switched off, so a save
  // keeps them instead of clearing them.
  const [entraSync, sites, departments, roles, groups, managers] = await Promise.all([
    getSetting("entraSync"),
    db.site.findMany({ where: listedOrChosen({ isActive: true }, user?.siteId ? [user.siteId] : []), orderBy: { name: "asc" } }),
    db.department.findMany({ orderBy: { name: "asc" }, include: { site: true } }),
    // Phase 364: "Change requester" is a requester's role (the box below), not one of these.
    db.role.findMany({ where: { name: { notIn: ["Requester", CHANGE_REQUESTER_ROLE] } }, orderBy: { name: "asc" } }),
    // The groups to tick (Phase 279: the save keeps memberships of the others, see group-members.ts).
    db.technicianGroup.findMany({ where: userFormGroup, orderBy: { name: "asc" }, include: { site: true } }),
    db.user.findMany({ where: listedOrChosen({ isActive: true, NOT: { id } }, user?.reportingToId ? [user.reportingToId] : []), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
  ]);
  if (!isNew && !user) notFound();
  // A requester opened to be made a technician (Technicians > Add from existing people, or the
  // requester's "Change to technician"): the technician form, which on Save turns them into one.
  const promote = user?.userType === "REQUESTER" && sp.as === "technician" && !user.anonymizedAt;
  const userType = promote ? "TECHNICIAN" : (user?.userType ?? (sp.type === "REQUESTER" ? "REQUESTER" : "TECHNICIAN"));
  // Phase 421: a requester's customer (their own stays listed, marked, once switched off).
  const customers =
    userType === "REQUESTER"
      ? await db.customer.findMany({ where: listedOrChosen({ isActive: true }, user?.customerId ? [user.customerId] : []), orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } })
      : [];
  // Phase 480: a linked person's details come from Microsoft at each sync.
  const fromMicrosoft = Boolean(user?.entraOid);
  const roleIds = new Set(user?.roles.map((r) => r.roleId));
  const groupIds = new Set(user?.technicianGroups.map((g) => g.groupId));
  // Phase 311: memberships of switched-off groups, which the boxes cannot show, each with a Remove box.
  const keptGroups = (user?.technicianGroups ?? [])
    .filter((m) => !m.group.isActive)
    .map((m) => ({ id: m.group.id, name: m.group.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Opened from the console's Requesters tab: back there, not to Setup.
  const back = promote ? "/admin/users/promote" : sp.from === "requesters" && userType === "REQUESTER" ? "/requesters" : `/admin/users?type=${userType}`;

  // Phase 252: an anonymized person stays as they are; with Privacy settings on, anyone else
  // (but yourself) can be anonymized here, and a stopped erase can be finished.
  if (user?.anonymizedAt) {
    return (
      <div className="max-w-3xl space-y-4">
        <PageHeader back={{ href: back, label: userType === "TECHNICIAN" ? "Technicians" : "Requesters" }} title={user.name} description="Anonymized" />
        <Card className="space-y-2 p-4 text-sm text-slate-700">
          <p>This person was anonymized on {formatDateTime(user.anonymizedAt)}. Their details can no longer be changed, and they cannot sign in.</p>
          {privacy.anonymize ? <p className="text-slate-500">Erasing again removes the PII fields now ticked in Privacy settings from their requests too.</p> : null}
        </Card>
        {privacy.anonymize ? (
          <ActionForm action={anonymizePerson.bind(null, user.id)} submitLabel="Erase again">
            <input type="hidden" name="confirm" value="on" />
          </ActionForm>
        ) : null}
      </div>
    );
  }

  // Phase 443: what waits on the approval of someone who can no longer decide; null for anyone who can.
  // Phase 449: said beside the address, where it is corrected.
  const unreached = user ? (await undeliverable([user.email])).get(user.email.toLowerCase()) : undefined;
  const approvalsLeft = user && !(user.isActive && user.loginEnabled) ? await movableApprovals(user.id) : null;

  return (
    <div>
      <PageHeader back={{ href: back, label: promote ? "Existing people" : userType === "TECHNICIAN" ? "Technicians" : "Requesters" }}
        title={isNew ? `New ${userType === "TECHNICIAN" ? "technician" : "requester"}` : promote ? `Make ${user!.name} a technician` : user!.name}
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
              {/* Phase 301: the reference's change of a technician to a requester. */}
              {user.userType === "TECHNICIAN" && user.id !== admin.id ? (
                <ConfirmButton
                  action={changeToRequesterAction.bind(null, user.id)}
                  label="Change to requester"
                  confirm={`Change ${user.name} to a requester? Their requests, problems and changes that are not closed become unassigned (closed and canceled ones stay theirs), and so do the open releases they engineer, their open tasks and their open project tasks and milestones; they go on the bench of the projects they do not manage, and leave their technician groups and roles. No one is notified.`}
                />
              ) : null}
              {user.userType === "REQUESTER" && !promote ? (
                <ButtonLink href={`/admin/users/${user.id}?as=technician`} variant="secondary">
                  Change to technician
                </ButtonLink>
              ) : null}
            </>
          ) : null
        }
      />
      {sp.changed === "requester" && user?.userType === "REQUESTER" ? (
        <p role="status" className="mb-4 max-w-3xl rounded-md border border-green-200 bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
          Changed to a requester. Now unassigned: {Number(sp.requests ?? 0)} request(s), {Number(sp.problems ?? 0)} problem(s), {Number(sp.changes ?? 0)} change(s), {Number(sp.releases ?? 0)} release(s), {Number(sp.tasks ?? 0)} task(s), {Number(sp.ptasks ?? 0)} project task(s) and {Number(sp.milestones ?? 0)} milestone(s). On the bench of {Number(sp.projects ?? 0)} project(s).
        </p>
      ) : null}
      {promote ? (
        <p role="note" className="mb-4 max-w-3xl rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-[0.8125rem] text-indigo-900">
          {user!.name} is a requester now. Pick their roles and technician groups, then Save to make them a technician. Their requests stay theirs, and they keep signing in the same way{user!.entraOid ? " (with Microsoft)" : ""}.
        </p>
      ) : null}
      {isNew && userType === "TECHNICIAN" ? (
        <p className="mb-4 max-w-3xl text-[0.8125rem] text-slate-600">
          Already in the desk, for example synced from Microsoft?{" "}
          <Link href="/admin/users/promote" className="font-medium text-indigo-700 hover:underline">
            Add them from existing people
          </Link>{" "}
          instead.
        </p>
      ) : null}
      {/* Phase 360: the person's own profile picture; an administrator can only take it away. Outside the form below: it has a form of its own. */}
      {user?.avatarVersion ? (
        <section aria-label="Profile picture" className="mb-6 flex max-w-3xl flex-wrap items-center gap-4 rounded-lg border border-slate-200 p-3">
          <Avatar name={user.name} src={avatarSrc(user)} className="h-16 w-16 bg-slate-100 text-lg font-medium text-slate-600" />
          <div className="min-w-0 flex-1 text-[0.8125rem] text-slate-600">
            <p className="font-medium text-sd-title">Profile picture</p>
            <p>{user.name} uploaded this picture in My account. Removing it shows their initials again; they can upload another.</p>
          </div>
          <ConfirmButton action={removeUserPicture.bind(null, user.id)} label="Remove profile picture" confirm={`Remove ${user.name}'s profile picture? Their initials show instead.`} />
        </section>
      ) : null}
      <ActionForm action={saveUser.bind(null, isNew ? null : id)} className="max-w-3xl space-y-6">
        <input type="hidden" name="userType" value={userType} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" name="name">
            <Input name="name" defaultValue={user?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Email" name="email">
            <Input name="email" type="email" defaultValue={user?.email} required />
            {unreached ? (
              <p data-undelivered className="mt-1 text-xs text-red-700">
                Emails to this address do not arrive. {BOUNCE_TEXT[unreached.kind]}
              </p>
            ) : null}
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
            <Select name="siteId" options={sites.map((s) => ({ value: s.id, label: choiceLabel(s.name, s.isActive) }))} placeholder="— None —" defaultValue={user?.siteId ?? ""} />
          </Field>
          {userType === "REQUESTER" ? (
            <Field label="Customer" name="customerId" hint={isNew ? "Left empty, the customer that has this person's mail domain is used." : undefined}>
              <Select name="customerId" options={customers.map((c) => ({ value: c.id, label: choiceLabel(c.name, c.isActive) }))} placeholder="— None —" defaultValue={user?.customerId ?? ""} />
            </Field>
          ) : null}
          <Field label="Department" name="departmentId">
            <Select
              name="departmentId"
              options={departments.map((d) => ({ value: d.id, label: d.site ? `${d.name} (${d.site.name})` : d.name }))}
              placeholder="— None —"
              defaultValue={user?.departmentId ?? ""}
            />
          </Field>
          <Field
            label="Reports to"
            name="reportingToId"
            hint={`Used for manager approvals and escalations.${fromMicrosoft && entraSync.managers ? " Filled in from the manager in Microsoft at each sync: change it there." : ""}`}
          >
            <Select
              name="reportingToId"
              options={managers.map((m) => ({ value: m.id, label: choiceLabel(m.name, m.isActive) }))}
              placeholder="— None —"
              defaultValue={user?.reportingToId ?? ""}
            />
            <FieldError name="reportingToId" />
          </Field>
          {/* Phase 357: the reference's per-requester choice of the requests they may view. */}
          {userType === "REQUESTER" ? (
            <Field
              label="Requests they may view in the portal"
              name="requestViewScope"
              hint="Besides their own; they can read these, not reply to, close or cancel them. A choice here takes the place of the portal setting for this person. A department, site or customer choice needs their Department, Site or Customer above; without it they see only their own. The customer choice also shows the customer's service contracts while the Contracts tab is ticked in the portal settings."
            >
              <Select
                name="requestViewScope"
                options={REQUEST_VIEW_SCOPE_KEYS.map((k) => ({ value: k, label: REQUEST_VIEW_SCOPES[k] }))}
                placeholder="Follow the portal setting"
                defaultValue={storedViewScope(user?.requestViewScope) ?? ""}
              />
              <FieldError name="requestViewScope" />
            </Field>
          ) : null}
        </div>

        {/* Phase 480: a sync from Microsoft fills these in too. */}
        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium">Office and address</legend>
          {fromMicrosoft && entraSync.updateProfiles ? <p className="mb-3 text-xs text-slate-500">This person comes from Microsoft: at each sync a detail filled in there replaces the one here. Change it there.</p> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Office" name="officeLocation" hint="Room, floor or building, as text. The Site above is what rules and permissions use.">
              <Input name="officeLocation" defaultValue={user?.officeLocation ?? undefined} maxLength={200} />
            </Field>
            <Field label="Company" name="company">
              <Input name="company" defaultValue={user?.company ?? undefined} maxLength={200} />
            </Field>
            <Field label="Street" name="streetAddress">
              <Input name="streetAddress" defaultValue={user?.streetAddress ?? undefined} maxLength={500} />
            </Field>
            <Field label="City" name="city">
              <Input name="city" defaultValue={user?.city ?? undefined} maxLength={100} />
            </Field>
            <Field label="State or province" name="state">
              <Input name="state" defaultValue={user?.state ?? undefined} maxLength={100} />
            </Field>
            <Field label="Postal code" name="postalCode">
              <Input name="postalCode" defaultValue={user?.postalCode ?? undefined} maxLength={40} />
            </Field>
            <Field label="Country" name="country">
              <Input name="country" defaultValue={user?.country ?? undefined} maxLength={100} />
            </Field>
            <Field label="Other mail address" name="otherEmail" hint="Only to read: the desk writes to the address above, and mail from this one is not matched to them.">
              <Input name="otherEmail" type="email" defaultValue={user?.otherEmail ?? undefined} />
              <FieldError name="otherEmail" />
            </Field>
          </div>
        </fieldset>

        {userType === "TECHNICIAN" ? (
          <div className="grid gap-6 sm:grid-cols-2">
            <fieldset className="rounded-lg border border-slate-200 p-4">
              <legend className="px-1 text-sm font-medium">Roles</legend>
              <div className="space-y-2">
                {roles.map((r) => (
                  <Checkbox key={r.id} name="roleIds" value={r.id} label={r.name} defaultChecked={roleIds.has(r.id) || ((isNew || promote) && r.name === "Technician")} />
                ))}
              </div>
              <FieldError name="roleIds" />
            </fieldset>
            <fieldset className="rounded-lg border border-slate-200 p-4">
              <legend className="px-1 text-sm font-medium">Technician groups</legend>
              <KeptEntries entries={keptGroups} intro="Also in groups that are switched off (kept when you save)." />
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
          {/* Phase 364: gives the requester the "Change requester" role; the console stays closed to them. */}
          {userType === "REQUESTER" ? (
            <Checkbox name="raisesChanges" label="May raise changes in the portal" defaultChecked={user?.roles.some((r) => r.role.name === CHANGE_REQUESTER_ROLE) ?? false} />
          ) : null}
          {isNew ? <Checkbox name="sendInvite" label="Email an invitation to set a password" defaultChecked /> : null}
        </div>
      </ActionForm>
      {/* Phase 300: open work and setup still tied to this person. */}
      {user ? (
        <WorkWithPersonPanel work={await workWithPerson(user.id, { technician: user.userType === "TECHNICIAN" })} active={user.isActive}>
          {/* Phase 443: only for someone who can no longer decide; anyone else delegates in My account. */}
          {approvalsLeft !== null ? (
            <div className="mt-4 border-t border-slate-200 pt-3">
              <h3 className="mb-1 text-[0.8125rem] font-semibold">Move their approvals</h3>
              <p className="mb-2 text-[0.8125rem] text-slate-600">
                Gives every approval, CAB vote and purchase order step that waits on them to someone else, later stages included. Approvals others had delegated to them go back to those approvers. The new approver is told by email. Stage sign-offs follow the role on the change or release: change it there.
              </p>
              {/* The form stays when nothing is left, so that its message is still read. */}
              <ActionForm action={moveApprovalsAction.bind(null, user.id)} submitLabel="Move approvals" className="space-y-3" hideSubmit={approvalsLeft === 0}>
                {approvalsLeft === 0 ? (
                  <p className="text-[0.8125rem] text-slate-600">Nothing waits on their approval.</p>
                ) : (
                  <Field label="New approver's email address" name="approverEmail" id="approverEmail">
                    <Input id="approverEmail" name="approverEmail" type="email" autoComplete="off" className="w-80" />
                    <FieldError name="approverEmail" />
                  </Field>
                )}
              </ActionForm>
            </div>
          ) : null}
        </WorkWithPersonPanel>
      ) : null}
      {user && privacy.anonymize && user.id !== admin.id ? (
        <Card className="mt-8 max-w-3xl border-red-200 p-4">
          <h2 className="mb-1 text-sm font-semibold">Anonymize this person</h2>
          <p className="mb-3 text-[0.8125rem] text-slate-600">
            Their name is replaced, their email address and other details are cleared, they can no longer sign in, and the PII fields ticked in Privacy settings are erased from them and their requests. Their live chats are deleted with the files sent in them. This cannot be undone.
          </p>
          <ActionForm action={anonymizePerson.bind(null, user.id)} submitLabel="Anonymize">
            <Field label="Replace the name with" name="anonymizedName" id="anonymizedName">
              <Input id="anonymizedName" name="name" defaultValue={randomName()} maxLength={120} className="w-80" />
              <FieldError name="name" />
            </Field>
            <Checkbox name="confirm" label="I understand this cannot be undone" />
            <FieldError name="confirm" />
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
