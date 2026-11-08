import { ActionForm, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { entraView } from "@/lib/auth/entra-settings";
import { requireAdmin } from "@/lib/auth/session";
import { saveEntraSignInAction } from "./actions";

/** Phase 162: Setup > Sign in with Microsoft (Microsoft Entra ID, one organisation). */
export default async function SignInSettingsPage() {
  await requireAdmin("admin.users");
  const view = await entraView();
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
    </div>
  );
}
