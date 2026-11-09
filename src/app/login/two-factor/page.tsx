import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { groupSecret } from "@/lib/auth/totp";
import { accountFingerprint, openPending, PENDING_COOKIE, qrDataUrl, stageFor } from "@/lib/auth/two-factor";
import { db } from "@/lib/db";
import { instanceSettings } from "@/lib/instance";
import { CodeForm } from "./code-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: `Two-factor sign-in · ${(await instanceSettings()).name}` };
}

/** Phase 164: the second step of a password sign-in. */
export default async function TwoFactorPage() {
  const pending = openPending((await cookies()).get(PENDING_COOKIE)?.value);
  if (!pending) redirect("/login");
  const user = await db.user.findUnique({ where: { id: pending.u } });
  if (!user || !user.isActive || accountFingerprint(user) !== pending.fp) redirect("/login");
  const [stage, instance] = await Promise.all([stageFor(user), instanceSettings()]);
  const setup = stage === "enrol" && pending.cand ? { qr: await qrDataUrl(pending.cand, user.email, instance.name), key: groupSecret(pending.cand) } : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-sd-canvas bg-[radial-gradient(50rem_28rem_at_15%_0%,var(--color-indigo-100),transparent),radial-gradient(40rem_24rem_at_100%_100%,color-mix(in_oklab,var(--color-sd-coral)_18%,transparent),transparent)] px-4 py-8">
      <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow-pop">
        <h1 className="text-[1.5rem] font-extrabold tracking-[-0.025em] text-sd-title">Two-factor sign-in</h1>
        {stage === "verify" ? (
          <p className="mt-1 mb-6 text-[0.875rem] text-sd-muted">Open the authenticator app on your phone and enter the code it shows for {instance.name}.</p>
        ) : setup ? (
          <div className="mt-1 mb-6 space-y-3 text-sm text-slate-600">
            <p>Your organisation asks you to use two-factor sign-in. Set it up now: it takes a minute.</p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Install an authenticator app on your phone, such as Microsoft Authenticator or Google Authenticator, if you have none.</li>
              {setup.qr ? (
                <li>
                  In the app, add an account and scan this code.
                  {/* eslint-disable-next-line @next/next/no-img-element -- a data: address made here */}
                  <img src={setup.qr} alt="QR code for your authenticator app" width={176} height={176} className="mx-auto mt-2 block" />
                </li>
              ) : null}
              <li>
                {setup.qr ? "Cannot scan? Type this key instead" : "In the app, add an account and type this key"}: <code className="font-mono text-slate-900 break-all" data-testid="setup-key">{setup.key}</code>
              </li>
              <li>Enter the six-digit code the app now shows.</li>
            </ol>
          </div>
        ) : (
          <p className="mt-1 mb-6 text-[0.875rem] text-sd-muted">No code is needed for your account any more.</p>
        )}
        <CodeForm stage={setup ? "enrol" : stage === "verify" ? "verify" : "none"} />
        <Link href="/login" className="mt-5 block text-center text-[0.8125rem] font-medium text-indigo-700 hover:underline">
          Sign in as someone else
        </Link>
      </div>
    </main>
  );
}
