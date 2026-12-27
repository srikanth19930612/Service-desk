import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { fileRulesText } from "@/lib/upload-limits";
import { saveSettingsForm } from "../request-settings/actions";

/** Phase 503: Setup > Sign-in and file rules: how long a sign-in lasts, how long a password is, what may be attached. */
export default async function SignInRulesPage() {
  await requireAdmin("admin.users");
  const [signIn, files] = await Promise.all([getSetting("signInRules"), getSetting("fileRules")]);
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Sign-in and file rules" description="How long people stay signed in, how long a password must be, and which files can be attached." />
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Signing in</h2>
        <ActionForm action={saveSettingsForm.bind(null, "signInRules")} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Sign out after (hours without activity)" name="idleHours" hint="1 to 24. A shorter time holds at once, for people signed in now too.">
              <Input name="idleHours" type="number" min={1} max={24} defaultValue={signIn.idleHours} required />
              <FieldError name="idleHours" />
            </Field>
            <Field label="Sign out at the latest after (days)" name="maxDays" hint="1 to 14, however active the person is.">
              <Input name="maxDays" type="number" min={1} max={14} defaultValue={signIn.maxDays} required />
              <FieldError name="maxDays" />
            </Field>
            <Field label="Shortest password (characters)" name="minPassword" hint="12 to 64, with a letter and a number. It counts for the next password a person sets.">
              <Input name="minPassword" type="number" min={12} max={64} defaultValue={signIn.minPassword} required />
              <FieldError name="minPassword" />
            </Field>
          </div>
        </ActionForm>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Files people attach</h2>
        <p className="text-sm text-slate-600">Under a file field people read: “{fileRulesText(files)}” These rules also hold for files that arrive by email, one by one.</p>
        <ActionForm action={saveSettingsForm.bind(null, "fileRules")} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Files at once" name="maxFiles" hint="1 to 20.">
              <Input name="maxFiles" type="number" min={1} max={20} defaultValue={files.maxFiles} required />
              <FieldError name="maxFiles" />
            </Field>
            <Field label="Largest file (MB)" name="maxFileMb" hint="1 to 25.">
              <Input name="maxFileMb" type="number" min={1} max={25} defaultValue={files.maxFileMb} required />
              <FieldError name="maxFileMb" />
            </Field>
            <Field label="All files together (MB)" name="maxTotalMb" hint="1 to 25: the server takes no more at once.">
              <Input name="maxTotalMb" type="number" min={1} max={25} defaultValue={files.maxTotalMb} required />
              <FieldError name="maxTotalMb" />
            </Field>
          </div>
          <Field label="File types to refuse as well" name="alsoBlocked" hint="File endings, for example: zip, rar, docm. Programs, scripts and web pages are always refused.">
            <Input name="alsoBlocked" defaultValue={files.alsoBlocked} maxLength={300} />
            <FieldError name="alsoBlocked" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}