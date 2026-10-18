import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { ActionForm } from "@/components/action-form";
import { Field, Select } from "@/components/ui";
import { accentOf, ACCENTS, themeOf, THEMES } from "@/lib/appearance";
import { db } from "@/lib/db";
import { saveAppearance } from "./actions";
import { ChangePasswordForm } from "./change-password-form";

export default async function AccountPage() {
  const user = await requireUser();
  const look = await db.user.findUnique({ where: { id: user.id }, select: { uiTheme: true, uiAccent: true } });
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Link href={user.userType === "TECHNICIAN" ? "/" : "/portal"} className="text-sm text-indigo-700 underline">
        ← Back
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">My account</h1>
      <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
        <dt className="text-slate-500">Name</dt>
        <dd>{user.name}</dd>
        <dt className="text-slate-500">Email</dt>
        <dd>{user.email}</dd>
      </dl>
      <h2 className="mt-8 mb-4 text-lg font-semibold">Appearance</h2>
      <ActionForm action={saveAppearance} submitLabel="Save appearance" className="max-w-md space-y-3">
        <Field label="Theme" name="uiTheme">
          <Select name="uiTheme" defaultValue={themeOf(look?.uiTheme)} options={Object.entries(THEMES).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Accent colour" name="uiAccent">
          <Select name="uiAccent" defaultValue={accentOf(look?.uiAccent)} options={Object.entries(ACCENTS).map(([value, label]) => ({ value, label }))} />
        </Field>
      </ActionForm>
      <h2 className="mt-8 mb-4 text-lg font-semibold">Change password</h2>
      <ChangePasswordForm />
    </main>
  );
}
