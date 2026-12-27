"use client";

import Link from "next/link";
import { useActionState } from "react";
import { RecoveryCodes } from "@/components/recovery-codes";
import { submitCode } from "./actions";

const input =
  "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-widest shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200";

export function CodeForm({ stage }: { stage: "verify" | "mail" | "enrol" | "none" }) {
  const [state, action, pending] = useActionState(submitCode, undefined);

  if (state?.codes) {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          Two-factor sign-in is on.
        </p>
        <RecoveryCodes codes={state.codes} />
        {/* A full page load, so the new session is read from the start. */}
        <a href={state.next ?? "/"} className="block w-full rounded-lg bg-indigo-600 px-4 py-2 text-center text-sm font-semibold text-white hover:bg-indigo-700">
          I have saved my codes, continue
        </a>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      {stage === "none" ? null : (
        <div>
          <label htmlFor="code" className="block text-sm font-semibold text-sd-title">
            {stage === "enrol" ? "Code from the app" : stage === "mail" ? "Code from the email" : "Code"}
          </label>
          <input id="code" name="code" type="text" inputMode={stage === "enrol" || stage === "mail" ? "numeric" : "text"} autoComplete="one-time-code" autoFocus required maxLength={20} className={input} />
          {stage === "verify" ? <p className="mt-1 text-xs text-slate-500">The six digits your authenticator app shows, or one of your recovery codes.</p> : null}
        </div>
      )}
      {state?.error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state?.expired ? (
        <Link href="/login" className="block text-center text-sm text-indigo-700 underline">
          Back to sign in
        </Link>
      ) : (
        <button type="submit" disabled={pending} className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
          {pending ? "Checking…" : stage === "enrol" ? "Turn on and sign in" : stage === "none" || stage === "mail" ? "Continue" : "Sign in"}
        </button>
      )}
    </form>
  );
}
