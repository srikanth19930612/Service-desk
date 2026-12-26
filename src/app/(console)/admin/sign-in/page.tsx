import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, ButtonLink, Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { entraView } from "@/lib/auth/entra-settings";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { runEntraSyncAction, saveEntraSignInAction, saveEntraSyncAction } from "./actions";
import { SyncDetailsView } from "./sync-details";

/** Phase 162: Setup > Sign in with Microsoft (Microsoft Entra ID, one organisation). */
export default async function SignInSettingsPage() {
  await requireAdmin("admin.users");
  const [view, sync, last] = await Promise.all([entraView(), getSetting("entraSync"), getSetting("entraSyncState")]);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Sign in with Microsoft"
        description="Let people sign in with their Microsoft Entra ID (Microsoft 365) work account. Microsoft checks the password and any multi-factor sign-in; the desk links each account to its Entra user."
      />
      <Card className="space-y-2 p-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">Status:</span>
          {view.enabled ? <Badge color="#16a34a">On</Badge> : <Badge color="#94a3b8">Off</Badge>}
          {view.hasSecret ? <Badge color="#4f46e5">Client secret kept</Badge> : null}
        </div>
        <p>
          Redirect URI to register in Entra (Web platform): <code className="break-all rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">{view.redirectUri}</code>
        </p>
        <p className="text-slate-600">It is built from APP_URL in the server configuration. docs/MICROSOFT-ENTRA-SIGN-IN.md gives the Entra steps.</p>
        {!view.canSeal ? <p className="text-amber-700">SETTINGS_SECRET_KEY is not set in the server configuration, so the client secret cannot be kept yet.</p> : null}
      </Card>
      <ActionForm action={saveEntraSignInAction} className="space-y-4">
        <Checkbox name="enabled" label="Offer “Sign in with Microsoft” on the sign-in page" defaultChecked={view.enabled} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Directory (tenant) ID" name="tenant" hint="The GUID on the app's Overview page in Entra. One organisation only.">
            <Input name="tenant" defaultValue={view.tenant} placeholder="00000000-0000-0000-0000-000000000000" maxLength={36} autoComplete="off" />
            <FieldError name="tenant" />
          </Field>
          <Field label="Application (client) ID" name="clientId">
            <Input name="clientId" defaultValue={view.clientId} placeholder="00000000-0000-0000-0000-000000000000" maxLength={36} autoComplete="off" />
            <FieldError name="clientId" />
          </Field>
          <Field label="Client secret" name="secret" hint={view.hasSecret ? "Saved. Leave it empty to keep it (for the same tenant and application)." : "The secret's Value, shown once in Entra. Kept sealed; never shown again."}>
            <Input name="secret" type="password" autoComplete="new-password" maxLength={500} />
            <FieldError name="secret" />
          </Field>
          <Field label="Password sign-in" name="passwordSignIn" hint="Administrators keep their password either way, so Setup stays reachable if Microsoft does not.">
            <Select
              name="passwordSignIn"
              defaultValue={view.passwordSignIn}
              options={[
                { value: "everyone", label: "Everyone may still use a password" },
                { value: "admins", label: "Only administrators (Setup rights)" },
              ]}
            />
            <FieldError name="passwordSignIn" />
          </Field>
        </div>
        <Checkbox name="createUsers" label="Create a requester account for someone of the organisation who has none" defaultChecked={view.createUsers} />
        <p className="text-xs text-slate-500">
          Accounts are matched by the Entra user, once linked. The first sign-in links an account whose email equals the user&apos;s Entra user name (UPN). Guests of the organisation never sign in. Created accounts are requesters; technicians are made in Setup. Signing out ends the desk&apos;s session only, not the Microsoft one.
        </p>
      </ActionForm>
      <section className="space-y-3 pt-4" aria-labelledby="entra-sync">
        <h2 id="entra-sync" className="text-lg font-semibold">
          Sync users from Entra
        </h2>
        <p className="text-sm text-slate-600">
          Adds and updates the desk&apos;s people from Microsoft Entra ID with the app above. Give that app the application permission User.Read.All (and GroupMember.Read.All to sync one group), with admin consent. Accounts are matched as at sign-in: by Entra user once linked, else by user name (UPN) equal to the desk email.
        </p>
        <Card className="space-y-1 p-4 text-sm" data-sync-state="">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Last sync:</span>
            {last.at ? <span>{formatDateTime(new Date(last.at))}</span> : <span className="text-slate-500">Never</span>}
            {last.at ? last.ok ? <Badge color="#16a34a">Done</Badge> : <Badge color="#dc2626">Failed</Badge> : null}
          </div>
          {last.result ? (
            <p>
              {last.result.fetched} Entra users read: {last.result.created} added, {last.result.linked} linked, {last.result.updated} updated, {last.result.turnedOff} turned off
              {last.result.managers ? `, ${last.result.managers} managers filled in or changed` : ""}
              {last.result.departmentsMade ? `, ${last.result.departmentsMade} departments made` : ""}
              {last.result.kept ? `, ${last.result.kept} kept on` : ""}
              {last.result.conflicts ? `, ${last.result.conflicts} not matched (${last.result.conflictEmails.join(", ")})` : ""}
              {last.result.skipped ? `, ${last.result.skipped} guests or unnamed skipped` : ""}.
            </p>
          ) : null}
          {last.result?.missingNow && sync.turnOffLeavers ? <p className="text-amber-700">{last.result.missingNow} linked accounts were missing from Entra; missing again next run, they are turned off.</p> : null}
          {last.result?.note ? <p className="text-amber-700">{last.result.note}</p> : null}
          {last.error ? <p className="text-red-700">{last.error}</p> : null}
        </Card>
        {/* Phase 480: what that run filled in and left out, and the preview of the next one. */}
        {last.result?.details ? (
          <details className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
            <summary className="cursor-pointer font-medium text-sd-title">What the last sync filled in, and what it left out</summary>
            <div className="mt-3">
              <SyncDetailsView details={last.result.details} />
            </div>
          </details>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <ButtonLink href="/admin/sign-in/preview" prefetch={false} variant="secondary">
            Preview the next sync
          </ButtonLink>
          <p className="text-xs text-slate-500">Reads Microsoft and shows how many people would get a manager, a phone or a department. Changes nothing.</p>
        </div>
        <ActionForm action={saveEntraSyncAction} className="space-y-3">
          <Field label="Group (object ID)" name="groupId" hint="Sync only the members of this Entra group, nested groups included. Empty: every member of the organisation.">
            <Input name="groupId" defaultValue={sync.groupId} placeholder="00000000-0000-0000-0000-000000000000" maxLength={36} autoComplete="off" />
            <FieldError name="groupId" />
          </Field>
          <Checkbox name="createUsers" label="Add Entra users who have no desk account, as requesters" defaultChecked={sync.createUsers} />
          <Checkbox name="updateProfiles" label="Update names, job titles, phones, employee IDs, office, address and departments (a department the desk already has, by name)" defaultChecked={sync.updateProfiles} />
          <Checkbox name="managers" label="Fill in Reports to from the manager in Microsoft" defaultChecked={sync.managers} />
          <Checkbox name="createDepartments" label="Make departments the desk does not have yet" defaultChecked={sync.createDepartments} />
          <Checkbox name="sites" label="Give a requester without a site the site named like their office" defaultChecked={sync.sites} />
          <p className="text-xs text-slate-500">
            When both have a value, Microsoft&apos;s wins, managers included: change it there. An empty value there never wipes one typed here. Reports to decides who approves and where escalations go, so look at the preview before you switch it on. A manager who is not in the desk, is turned off, or would make the reporting lines go round in a circle is left out and listed. A technician&apos;s site is never changed.
          </p>
          <Checkbox name="turnOffLeavers" label="Turn off linked accounts whose Entra user is disabled, deleted or out of the group" defaultChecked={sync.turnOffLeavers} />
          <p className="text-xs text-slate-500">
            A disabled Entra user is turned off at once; a missing one only when two runs in a row miss it. Accounts with Setup rights are never turned off by a sync, a sync that would turn off more than a quarter of the linked accounts turns off none, and nobody is turned back on by a sync. Guests are never added. Email addresses are never changed.
          </p>
          <Checkbox name="daily" label="Sync every night (02:45 UTC)" defaultChecked={sync.daily} />
          <FieldError name="config" />
        </ActionForm>
        <ActionForm action={runEntraSyncAction} submitLabel="Sync now">
          <span />
        </ActionForm>
      </section>
    </div>
  );
}
