import Link from "next/link";
import { ResetForm } from "./reset-form";

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const { token } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold">Choose a new password</h1>
        {typeof token === "string" ? (
          <ResetForm token={token} />
        ) : (
          <p className="mt-4 text-sm text-red-600">This link is missing its token.</p>
        )}
        <Link href="/login" className="mt-6 block text-sm text-indigo-700 underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
