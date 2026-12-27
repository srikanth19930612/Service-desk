import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PASSWORD_KEEPER_ROLE } from "@/lib/permissions";
import { vaultReady } from "@/lib/vault/box";
import { KEY_BACK_STEPS, SWITCH_ON_STEPS } from "@/lib/vault/switch-on";

/**
 * Phase 510: Setup > Password manager. Says whether the password vault is on, and how to switch it
 * on. Until now a desk without a vault key showed no trace of it: no menu entry, no role, no page.
 * For administrators of the whole desk only. It never takes, makes or shows a key: that is done on
 * the server, by the person who looks after it. A desk that keeps logins but lost its key line is
 * told to put the saved key back, never to make a new one.
 */
export default async function PasswordManagerPage() {
  const { scope } = await requirePermission("admin.users", "manage");
  if (scope !== "ALL") redirect("/forbidden");
  const on = vaultReady();
  const kept = on ? 0 : await db.credential.count();
  const steps = kept ? KEY_BACK_STEPS : SWITCH_ON_STEPS;

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Password manager" description="Keeps the logins of your customers' systems (servers, firewalls, applications), sealed, with a log of who opened which one and when." />

      <Card className="space-y-2 p-5 text-[0.875rem] text-slate-700" data-password-manager={on ? "on" : kept ? "key-missing" : "off"}>
        <h2 className="text-base font-semibold text-sd-text">Password manager: {on ? "on" : kept ? "off, its key is missing" : "off"}</h2>
        {on ? (
          <p>
            <Link href="/passwords" className="text-indigo-700 underline">Passwords</Link> is in the menu of administrators, of everyone who holds the role {PASSWORD_KEEPER_ROLE}, and of anyone else whose role may see the
            logins.
          </p>
        ) : kept ? (
          <>
            <p>
              This desk keeps {kept} {kept === 1 ? "login" : "logins"}, but the server no longer has the key their passwords were sealed with. That happens when the settings file is put back to an earlier one. Nothing is
              lost while you have your saved copy of the key.
            </p>
            <p>
              <strong className="font-semibold text-sd-text">Do not make a new key.</strong> It would open none of these passwords. Put the saved copy back, as below.
            </p>
          </>
        ) : (
          <>
            <p>It is part of this desk, but it is switched off: the server has no key for it yet, so nothing can be kept. Passwords comes into the menu once it is on.</p>
            <p>
              It is switched on once, on the server, by the person who looks after it. A key is never typed on this page: whoever has the key and a backup can read every kept password, so it stays out of the
              desk and out of the browser.
            </p>
          </>
        )}
      </Card>

      {on ? null : (
        <Card className="space-y-4 p-5 text-[0.875rem] text-slate-700">
          <h2 className="text-base font-semibold text-sd-text">{kept ? "How to put the key back" : "How to switch it on"}</h2>
          <ol className="list-decimal space-y-4 pl-5">
            {steps.map((step) => (
              <li key={step.title}>
                <p>
                  <strong className="font-semibold text-sd-text">{step.title}.</strong> {step.before}
                </p>
                <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-sd-text" tabIndex={0} role="region" aria-label={`Commands: ${step.title}`}>
                  {step.commands}
                </pre>
                <p className="mt-1">{step.after}</p>
              </li>
            ))}
            <li>
              <strong className="font-semibold text-sd-text">Open this page again.</strong> It says &quot;Password manager: on&quot;, and Passwords is in your menu.
            </li>
          </ol>
          <p className="text-slate-600">The deployment guide, section 11 &quot;Passwords&quot;, has the same commands and what to know about the key.</p>
        </Card>
      )}

      {kept ? null : (
        <Card className="space-y-2 p-5 text-[0.875rem] text-slate-700">
          <h2 className="text-base font-semibold text-sd-text">{on ? "What to do next" : "Once it is on"}</h2>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Set up an authenticator app in <Link href="/account#two-factor" className="text-indigo-700 underline">My account</Link>: the vault opens only with a fresh code from it. Someone who signs in with Microsoft only
              signs out and in again once after that.
            </li>
            <li>
              Give the role {PASSWORD_KEEPER_ROLE} to the people who look after the passwords and watch who opens them, under{" "}
              <Link href="/admin/users?type=TECHNICIAN" className="text-indigo-700 underline">Technicians</Link>. They add and change logins and read the whole log. Each of them sets up an app too.
            </li>
            <li>
              For technicians who only use the passwords, make a <Link href="/admin/roles/new" className="text-indigo-700 underline">new role</Link>. In its row Passwords (vault) choose view and reveal (far to the right):
              All, or Site for only the one site set on the person&apos;s page. They show and copy passwords, but change none and do not see the whole log.
            </li>
            <li>
              {on ? (
                <>
                  Bring your spreadsheet in with <Link href="/passwords/import" className="text-indigo-700 underline">Passwords &gt; Add from a file</Link>
                </>
              ) : (
                <>Bring your spreadsheet in with Passwords &gt; Add from a file</>
              )}
              . Open two or three logins and compare them, then delete the spreadsheet and every copy of it.
            </li>
            {on ? (
              <li>
                <Link href="/passwords/key" className="text-indigo-700 underline">Passwords &gt; Vault key</Link> says which key is in use. The deployment guide says how to change it.
              </li>
            ) : null}
          </ol>
        </Card>
      )}
    </div>
  );
}
