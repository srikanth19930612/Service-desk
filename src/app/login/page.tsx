import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";
import { instanceSettings, logoUrl } from "@/lib/instance";
import Image from "next/image";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `Sign in · ${(await instanceSettings()).name}` };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.userType === "TECHNICIAN" ? "/" : "/portal");
  const { next, reset } = await searchParams;
  const instance = await instanceSettings();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        {instance.logo ? <Image src={logoUrl(instance.logo)} alt="" width={192} height={40} unoptimized className="mb-4 h-10 w-auto max-w-[12rem] object-contain" /> : null}
        <h1 className="text-xl font-semibold text-slate-900">{instance.name}</h1>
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
