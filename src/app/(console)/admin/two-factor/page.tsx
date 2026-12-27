import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { hasSetupRights } from "@/lib/auth/setup-rights";
import { TWO_FACTOR_RULES, twoFactorRequired } from "@/lib/auth/two-factor-rule";
import { db } from "@/lib/db";
import { outgoingConfig } from "@/lib/mail/config";
import { canSealSecrets } from "@/lib/secret-box";
import { getSetting } from "@/lib/settings";
import { saveTwoFactorRule } from "./actions";

/** Phase 164: Setup > Two-factor sign-in. */
export default async function TwoFactorSettingsPage() {
  await requireAdmin("admin.users");
  const [{ required }, people, outgoing] = await Promise.all([
    getSetting("twoFactor"),
    db.user.findMany({
      where: { isActive: true, loginEnabled: true },
      select: { userType: true, totpEnabledAt: true, roles: { select: { role: { select: { permissions: { select: { module: true, action: true, scope: true } } } } } } },
    }),
    outgoingConfig(),
  ]);
  const using = people.filter((p) => p.totpEnabledAt);
  const notYet = people.filter((p) => !p.totpEnabledAt && twoFactorRequired(required, { userType: p.userType, admin: hasSetupRights(p.roles.flatMap((r) => r.role.permissions)) }));
  const canSeal = canSealSecrets();

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Two-factor sign-in"
        description="After the password, ask for a six-digit code from an authenticator app on the person's phone, so a stolen password alone does not open the account."
      />
      <Card className="space-y-2 p-4 text-sm">
        <p>
          <span className="font-medium">{using.length}</span> {using.length === 1 ? "person uses" : "people use"} two-factor sign-in ({using.filter((p) => p.userType === "TECHNICIAN").length} technicians).
        </p>
        {required !== "none" ? (
          <p>
            <span className="font-medium">{notYet.length}</span> {notYet.length === 1 ? "person the rule covers has" : "people the rule covers have"} not set it up yet; each is asked to at their next sign-in with a password, after a code mailed to their address.
          </p>
        ) : null}
        <p className="text-slate-600">
          Sign-in with Microsoft does not ask for this code: Microsoft&apos;s own multi-factor rules (Conditional Access) apply there. Someone who lost their phone and recovery codes can have it reset from their page under Technicians or Requesters.
        </p>
        {!canSeal ? <p className="text-amber-700">SETTINGS_SECRET_KEY is not set in the server configuration, so nobody can set up an authenticator app yet.</p> : null}
        {!outgoing ? (
          <p className="text-amber-700">
            No outgoing mail server is set up, so nobody can set up an authenticator app at sign-in: that needs a code mailed to the person. Until mail is set up, people the rule covers sign in with their password alone; they can still set it up in My account.
          </p>
        ) : null}
      </Card>
      <ActionForm action={saveTwoFactorRule} className="space-y-4">
        <Field label="Who must use two-factor sign-in" name="required" hint="Everyone else may still turn it on for themselves in My account.">
          <Select name="required" defaultValue={required} options={Object.entries(TWO_FACTOR_RULES).map(([value, label]) => ({ value, label }))} />
          <FieldError name="required" />
        </Field>
      </ActionForm>
    </div>
  );
}
