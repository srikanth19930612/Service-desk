import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ENTRA_FAILURE_TEXT, type EntraFailure } from "@/lib/auth/entra";
import { entraOffered } from "@/lib/auth/entra-settings";
import { getCurrentUser } from "@/lib/auth/session";
import { noticeShown } from "@/lib/privacy/notice";
import { getSetting } from "@/lib/settings";
import { LoginForm } from "./login-form";
import { instanceSettings, logoUrl } from "@/lib/instance";
import Image from "next/image";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `Sign in · ${(await instanceSettings()).name}` };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reset?: string; sso?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect(user.userType === "TECHNICIAN" ? "/" : "/portal");
  const { next, reset, sso } = await searchParams;
  const [instance, microsoft, entra, notice] = await Promise.all([instanceSettings(), entraOffered(), getSetting("entraSignIn"), getSetting("privacyNotice")]);
  // SEC-26: said to everyone up front, so a refused password never needs its own message.
  const adminsOnly = microsoft && entra.passwordSignIn === "admins";
  // Only our own fixed messages: nothing from the address bar is shown as it came.
  const ssoError = sso && Object.hasOwn(ENTRA_FAILURE_TEXT, sso) ? ENTRA_FAILURE_TEXT[sso as EntraFailure] : null;
  const start = `/auth/entra/start${next ? `?next=${encodeURIComponent(next)}` : ""}`;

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
        {ssoError ? (
          <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {ssoError}
          </p>
        ) : null}
        {microsoft ? (
          <>
            {/* A plain link: the jump to Microsoft is a redirect of a GET, never a form post. */}
            <a href={start} className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
                <rect x="0" y="0" width="7.5" height="7.5" fill="#f25022" />
                <rect x="8.5" y="0" width="7.5" height="7.5" fill="#7fba00" />
                <rect x="0" y="8.5" width="7.5" height="7.5" fill="#00a4ef" />
                <rect x="8.5" y="8.5" width="7.5" height="7.5" fill="#ffb900" />
              </svg>
              Sign in with Microsoft
            </a>
            <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
              <span className="h-px flex-1 bg-slate-200" />
              {adminsOnly ? "administrators only: with a password" : "or with a password"}
              <span className="h-px flex-1 bg-slate-200" />
            </div>
          </>
        ) : null}
        <LoginForm next={next} />
        <Link href="/forgot-password" className="mt-5 block text-center text-[0.8125rem] font-medium text-indigo-700 hover:underline">
          Forgot password?
        </Link>
        {noticeShown(notice) ? (
          <Link href="/privacy-notice" className="mt-2 block text-center text-[0.8125rem] text-sd-muted hover:underline">
            {notice.title}
          </Link>
        ) : null}
      </div>
    </main>
  );
}
