import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ENTRA_FAILURE_TEXT, type EntraFailure } from "@/lib/auth/entra";
import { entraOffered } from "@/lib/auth/entra-settings";
import { getCurrentUser } from "@/lib/auth/session";
import { portalWords } from "@/lib/portal-words";
import { noticeShown } from "@/lib/privacy/notice";
import { getSetting } from "@/lib/settings";
import { LoginForm } from "./login-form";
import { instanceSettings } from "@/lib/instance";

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
  const [instance, microsoft, entra, notice, portal] = await Promise.all([instanceSettings(), entraOffered(), getSetting("entraSignIn"), getSetting("privacyNotice"), getSetting("portal")]);
  // SEC-26: said to everyone up front, so a refused password never needs its own message.
  const adminsOnly = microsoft && entra.passwordSignIn === "admins";
  // Only our own fixed messages: nothing from the address bar is shown as it came.
  const ssoError = sso && Object.hasOwn(ENTRA_FAILURE_TEXT, sso) ? ENTRA_FAILURE_TEXT[sso as EntraFailure] : null;
  const start = `/auth/entra/start${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <>
      <h1 className="text-2xl font-extrabold tracking-[-0.025em] text-sd-title [overflow-wrap:anywhere]">
        <span className="sr-only">Sign in to </span>
        {instance.name}
      </h1>
      <p className="mt-1 mb-6 text-sm text-sd-muted [overflow-wrap:anywhere]">{portalWords(portal).signInText}</p>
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
          <a href={start} className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-sd-input bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
              <rect x="0" y="0" width="7.5" height="7.5" fill="#f25022" />
              <rect x="8.5" y="0" width="7.5" height="7.5" fill="#7fba00" />
              <rect x="0" y="8.5" width="7.5" height="7.5" fill="#00a4ef" />
              <rect x="8.5" y="8.5" width="7.5" height="7.5" fill="#ffb900" />
            </svg>
            Sign in with Microsoft
          </a>
          <div className="my-5 flex items-center gap-3 text-xs text-sd-muted">
            <span className="h-px flex-1 bg-slate-200" />
            {adminsOnly ? "administrators only: with a password" : "or with a password"}
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        </>
      ) : null}
      <LoginForm next={next} />
      <Link href="/forgot-password" className="mx-auto mt-5 block w-fit text-sm font-medium text-indigo-700 hover:underline">
        Forgot password?
      </Link>
      {noticeShown(notice) ? (
        <Link href="/privacy-notice" className="mx-auto mt-2 block w-fit text-sm text-sd-muted hover:underline">
          {notice.title}
        </Link>
      ) : null}
    </>
  );
}
