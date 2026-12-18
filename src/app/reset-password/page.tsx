import Link from "next/link";
import { ResetForm } from "./reset-form";

/** A token as sendPasswordLink makes it (32 random bytes, base64url). */
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  // SEC-27: links now carry the token after "#", which only the browser sees; the form reads it.
  // Links sent before the change carry "?token=" (an invite stays valid for 72 hours): still
  // accepted, and the form clears it from the address bar.
  const { token } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold">Choose a new password</h1>
        <ResetForm legacyToken={typeof token === "string" && TOKEN.test(token) ? token : null} />
        <Link href="/login" className="mt-6 block text-sm text-indigo-700 underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
