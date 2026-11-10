"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/action-form";
import { RecoveryCodes } from "@/components/recovery-codes";
import { cancelSetup, confirmSetup, newCodes, startSetup, turnOffMine, type TwoFactorState } from "./two-factor-actions";

const codeInput = "mt-1 block w-40 rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest";
const button = "rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60";

function Messages({ state }: { state: TwoFactorState }) {
  return (
    <>
      {state?.error ? (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      {state?.message ? (
        <p role="status" className="text-sm text-green-700">
          {state.message}
        </p>
      ) : null}
      {state?.codes ? <RecoveryCodes codes={state.codes} /> : null}
    </>
  );
}

/** One small form that asks for a code before doing something. */
function CodeAction({ action, id, label, submit, danger }: { action: (s: TwoFactorState, f: FormData) => Promise<TwoFactorState>; id: string; label: string; submit: string; danger?: boolean }) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className="space-y-2" noValidate>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="flex items-end gap-2">
        <input id={id} name="code" autoComplete="one-time-code" maxLength={20} required className={codeInput} />
        <button type="submit" disabled={pending} className={danger ? "rounded-md border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60" : button}>
          {submit}
        </button>
      </div>
      <Messages state={state} />
    </form>
  );
}

export function TwoFactorPanel({
  enabledAt,
  codesLeft,
  required,
  setup,
  canSeal,
  hasPassword,
}: {
  enabledAt: string | null;
  codesLeft: number;
  required: boolean;
  setup: { qr: string | null; key: string } | null;
  canSeal: boolean;
  /** Turning it on asks for the password, when the account has one. */
  hasPassword: boolean;
}) {
  const [confirmState, confirm, confirming] = useActionState(confirmSetup, undefined);

  // Just turned on: the recovery codes are shown once.
  if (confirmState?.codes) return <Messages state={confirmState} />;

  if (enabledAt) {
    return (
      <div className="max-w-xl space-y-5">
        <p className="text-sm text-slate-700">
          On since {enabledAt}. Signing in with your password also asks for a code from your authenticator app. {codesLeft} recovery {codesLeft === 1 ? "code is" : "codes are"} left.
        </p>
        <CodeAction action={newCodes} id="codes-code" label="New recovery codes: enter a code from your app or a recovery code" submit="Make new codes" />
        {required ? (
          <p className="text-sm text-slate-600">Your organisation requires two-factor sign-in for your account, so it cannot be turned off here.</p>
        ) : (
          <CodeAction action={turnOffMine} id="off-code" label="Turn off: enter a code from your app or a recovery code" submit="Turn off" danger />
        )}
      </div>
    );
  }

  if (setup) {
    return (
      <div className="max-w-xl space-y-3 text-sm text-slate-700">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Install an authenticator app on your phone, such as Microsoft Authenticator or Google Authenticator, if you have none.</li>
          {setup.qr ? (
            <li>
              In the app, add an account and scan this code.
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: address made on the server */}
              <img src={setup.qr} alt="QR code for your authenticator app" width={176} height={176} className="mt-2 block" />
            </li>
          ) : null}
          <li>
            {setup.qr ? "Cannot scan? Type this key instead" : "In the app, add an account and type this key"}: <code className="font-mono break-all text-slate-900" data-testid="setup-key">{setup.key}</code>
          </li>
          <li>Enter the six-digit code the app now shows.</li>
        </ol>
        <form action={confirm} className="space-y-2" noValidate>
          {hasPassword ? (
            <>
              <label htmlFor="setup-password" className="block text-sm font-medium text-slate-700">
                Your current password
              </label>
              <input id="setup-password" name="password" type="password" autoComplete="current-password" required className="mt-1 block w-64 rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </>
          ) : null}
          <label htmlFor="setup-code" className="block text-sm font-medium text-slate-700">
            Code from the app
          </label>
          <div className="flex items-end gap-2">
            <input id="setup-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} required className={codeInput} />
            <button type="submit" disabled={confirming} className={button}>
              Turn on
            </button>
          </div>
          <Messages state={confirmState} />
        </form>
        <ConfirmButton action={cancelSetup} label="Cancel" />
      </div>
    );
  }

  return (
    <div className="max-w-xl space-y-3 text-sm text-slate-700">
      <p>
        {required ? "Your organisation requires two-factor sign-in for your account: you will be asked to set it up when you next sign in, or set it up now." : "Two-factor sign-in is off."} With it on, signing in with your password also asks for a six-digit code from an authenticator app on your phone, so a stolen password alone is not enough.
      </p>
      {canSeal ? <ConfirmButton action={startSetup} label="Set up two-factor sign-in" variant="primary" /> : <p className="text-slate-600">Two-factor sign-in is not available yet: the server needs SETTINGS_SECRET_KEY. Ask your administrator.</p>}
    </div>
  );
}
