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
    <main className="flex min-h-screen items-center justify-center bg-sd-canvas bg-[radial-gradient(50rem_28rem_at_15%_0%,var(--color-indigo-100),transparent),radial-gradient(40rem_24rem_at_100%_100%,color-mix(in_oklab,var(--color-sd-coral)_18%,transparent),transparent)] px-4">
      <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow-pop">
        {instance.logo ? (
          <Image src={logoUrl(instance.logo)} alt="" width={192} height={40} unoptimized className="mb-5 h-10 w-auto max-w-[12rem] object-contain" />
        ) : (
          <span aria-hidden className="mb-5 flex h-12 w-12 items-center justify-center rounded-[1rem] bg-linear-to-br from-indigo-600 to-indigo-400 text-[1.25rem] font-extrabold text-white">
            {instance.name.trim().charAt(0).toUpperCase() || "S"}
          </span>
        )}
        <h1 className="text-[1.5rem] font-extrabold tracking-[-0.025em] text-sd-title">{instance.name}</h1>
        <p className="mt-1 mb-6 text-[0.875rem] text-sd-muted">Sign in to continue</p>
        {reset ? (
          <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
            Your password was changed. Sign in with the new password.
          </p>
        ) : null}
        <LoginForm next={next} />
        <Link href="/forgot-password" className="mt-5 block text-center text-[0.8125rem] font-medium text-indigo-700 hover:underline">
          Forgot password?
        </Link>
      </div>
    </main>
  );
}
