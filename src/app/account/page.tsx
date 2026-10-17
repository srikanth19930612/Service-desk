import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { ChangePasswordForm } from "./change-password-form";

export default async function AccountPage() {
  const user = await requireUser();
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
      <h2 className="mt-8 mb-4 text-lg font-semibold">Change password</h2>
      <ChangePasswordForm />
    </main>
  );
}
