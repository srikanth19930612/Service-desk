import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { mayGiveAccess } from "@/lib/vault/access";
import { vaultReady } from "@/lib/vault/box";
import { keySavedState } from "@/lib/vault/key-saved";
import { KEY_BACK_STEPS, SWITCH_ON_STEPS } from "@/lib/vault/switch-on";
import { AccessLists } from "./access-lists";
import { confirmKeySavedAction } from "./actions";

const code = "mt-2 overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-sd-text";

/**
 * Phase 510: Setup > Password manager. For administrators of the whole desk only. It never takes,
 * makes or shows a key: that is done on the server, by the person who looks after it. A desk that
 * keeps logins but lost its key line is told to put the saved key back, never to make a new one.
 * Phase 512: once it is on, everything about running it is here and not on Passwords itself: who has access,
 * what people who left still know, the safety copy of the key, and the way to the audit log. What only the
 * server's keeper needs is folded away.
 */
export default async function PasswordManagerPage() {
  const { user, scope } = await requirePermission("admin.users", "manage");
  if (scope !== "ALL") redirect("/forbidden");
  const on = vaultReady();
  const kept = on ? 0 : await db.credential.count();
  const saved = on ? await keySavedState() : null;
  const steps = kept ? KEY_BACK_STEPS : SWITCH_ON_STEPS;
  const header = <PageHeader title="Password manager" description="One safe place for the passwords of your customers' servers, switches, storage and applications." />;

  if (on && saved) {
    return (
      <div className="space-y-7">
        <div data-password-manager="on">
          <PageHeader
            title="Password manager"
            description="Who may open Passwords, and what was done there. It is on: people find it in the menu, under Passwords."
            actions={
              <>
                <ButtonLink href="/admin/audit-log?entity=Credential" variant="secondary">
                  Audit log of passwords
                </ButtonLink>
                <ButtonLink href="/passwords" variant="secondary">
                  Open Passwords
                </ButtonLink>
              </>
            }
          />
        </div>
        {mayGiveAccess(user) ? <AccessLists /> : <p className="max-w-3xl rounded-lg bg-white px-4 py-3 text-[0.875rem] text-sd-text shadow-card">Who has access is said by an administrator whose own role opens every password. Yours does not.</p>}
        <Card id="safety-copy" className="max-w-3xl scroll-mt-20 space-y-3 p-5 text-[0.875rem] text-sd-text" data-safety-copy={saved.saved ? "done" : "open"}>
          <h2 className="text-base font-semibold text-sd-title">Safety copy: {saved.saved ? "done" : "not confirmed yet"}</h2>
          {saved.saved ? (
            <p>
              {saved.by} confirmed on {saved.at} that it is kept in two safe places. Keep it that way: if the server is lost, the passwords open only with it.
            </p>
          ) : (
            <>
              <p>The passwords are locked with one key, which is on the server only. If the server is lost and nobody has a copy of that key, no one can open the passwords again. So make a copy, once:</p>
              <ol className="list-decimal space-y-2 pl-5">
                <li>
                  The person who looks after the server types this there, in the desk&apos;s folder. It shows one line.
                  <pre className={code} tabIndex={0} role="region" aria-label="Command: show the key">
                    {SWITCH_ON_STEPS[1].commands}
                  </pre>
                </li>
                <li>Save that line in two safe places: for example printed in the office safe, and in the owner&apos;s own password app. Not on the server, not in a mail.</li>
                <li>Come back here and confirm.</li>
              </ol>
              <ConfirmButton action={confirmKeySavedAction} label="It is saved in two places" confirm="Is the key really saved in two places away from the server? Without it nobody can open the passwords if the server is lost." />
            </>
          )}
        </Card>
        <details className="max-w-3xl rounded-lg bg-white shadow-card">
          <summary className="cursor-pointer px-5 py-3.5 text-[0.875rem] font-semibold text-sd-title">For the person who looks after the server</summary>
          <div className="space-y-2 border-t border-sd-border px-5 py-4 text-[0.875rem] text-sd-text">
            <p>
              <Link href="/passwords/key" className="text-indigo-700 underline">
                Vault key
              </Link>{" "}
              says which key is in use and that every password opens with it. The deployment guide, section 11 &quot;Passwords&quot;, says how to change the key.
            </p>
            <p>People can also get access through a role: administrators and the role Password keeper have it. For everyone else use Give access, above.</p>
          </div>
        </details>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-4">
      {header}
      <Card className="space-y-2 p-5 text-[0.875rem] text-slate-700" data-password-manager={kept ? "key-missing" : "off"}>
        <h2 className="text-base font-semibold text-sd-text">Password manager: {kept ? "off, its key is missing" : "off"}</h2>
        {kept ? (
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

      <Card className="space-y-4 p-5 text-[0.875rem] text-slate-700">
        <h2 className="text-base font-semibold text-sd-text">{kept ? "How to put the key back" : "How to switch it on"}</h2>
        <ol className="list-decimal space-y-4 pl-5">
          {steps.map((step) => (
            <li key={step.title}>
              <p>
                <strong className="font-semibold text-sd-text">{step.title}.</strong> {step.before}
              </p>
              <pre className={code} tabIndex={0} role="region" aria-label={`Commands: ${step.title}`}>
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
    </div>
  );
}
