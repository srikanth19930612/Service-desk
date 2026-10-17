import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · SVNT Service Desk" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.userType === "TECHNICIAN" ? "/" : "/portal");
  const { next, reset } = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">SVNT Service Desk</h1>
        <p className="mt-1 mb-6 text-sm text-slate-500">Sign in to continue</p>
        {reset ? (
          <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
            Your password was changed. Sign in with the new password.
          </p>
        ) : null}
        <LoginForm next={next} />
        <Link href="/forgot-password" className="mt-4 block text-center text-sm text-indigo-700 underline">
          Forgot password?
        </Link>
      </div>
    </main>
  );
}
