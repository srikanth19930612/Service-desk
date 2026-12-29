"use client";

import { useActionState, useState } from "react";
import { ConfirmButton } from "@/components/action-form";
import { RecoveryCodes } from "@/components/recovery-codes";
import { cancelSetup, confirmSetup, newCodes, startSetup, turnOffMine, type TwoFactorState } from "./two-factor-actions";

const codeInput = "mt-1 block w-40 rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tracking-widest";
const button = "rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60";
/** Phase 515. A plain link, like the sign-in button: the jump to Microsoft is a redirect of a GET. */
const CONFIRM_HREF = "/auth/entra/confirm";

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
  account,
  microsoft,
  confirmed,
  confirmError,
}: {
  enabledAt: string | null;
  codesLeft: number;
  required: boolean;
  setup: { qr: string | null; key: string } | null;
  canSeal: boolean;
  /** Turning it on asks for the password, when the account has one. */
  hasPassword: boolean;
  /** Whose account this is: someone with two accounts could set up the wrong one. */
  account: string;
  /** Linked to a Microsoft account, and sign-in with Microsoft is on: confirming there replaces the password. */
  microsoft: boolean;
  /** The set-up in progress was confirmed with Microsoft. */
  confirmed: boolean;
  /** Why confirming with Microsoft did not work, just now. */
  confirmError: string | null;
}) {
  // Kept here, not in the box: React empties a form after each try, and after a wrong code the
  // password would be missing from the next one. Only a wrong password is emptied.
  const [password, setPassword] = useState("");
  const [confirmState, confirm, confirming] = useActionState(async (before: TwoFactorState, form: FormData) => {
    const after = await confirmSetup(before, form);
    if (after?.wrongPassword) setPassword("");
    return after;
  }, undefined);
  const viaMicrosoft = hasPassword && microsoft;
  // What went wrong at Microsoft is over once the person takes the password way.
  const [byPassword, setByPassword] = useState(false);
  const failed =
    confirmError && !confirmState && !byPassword ? (
      <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
        {confirmError}
      </p>
    ) : null;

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
        {failed}
        <p data-setup-for>
          {confirmed ? "Microsoft confirmed that it is you. " : ""}You are setting this up for <strong className="font-semibold text-slate-900">{account}</strong>.
        </p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Install an authenticator app on your phone, such as Microsoft Authenticator or Google Authenticator, if you have none.</li>
          {setup.qr ? (
            <li>
              In the app, add an account and scan this code. If an earlier try left an entry for this same account there, delete that one first.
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
          {hasPassword && !confirmed ? (
            <>
              <label htmlFor="setup-password" className="block text-sm font-medium text-slate-700">
                Your current password
              </label>
              {viaMicrosoft ? (
                <p id="setup-password-hint" className="text-slate-600">
                  The one for this service desk, not your Microsoft password. Do you not know it?{" "}
                  <a href={CONFIRM_HREF} className="font-medium text-indigo-700 underline">
                    Confirm with Microsoft instead
                  </a>
                  . You then get a new code to scan.
                </p>
              ) : null}
              <input
                id="setup-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={viaMicrosoft ? "setup-password-hint" : undefined}
                className="mt-1 block w-64 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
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
      {failed}
      <p>
        {required ? "Your organisation requires two-factor sign-in for your account: you will be asked to set it up when you next sign in, or set it up now." : "Two-factor sign-in is off."} With it on, signing in with your password also asks for a six-digit code from an authenticator app on your phone, so a stolen password alone is not enough.
      </p>
      {canSeal && viaMicrosoft ? (
        <>
          <p>To set it up, sign in at Microsoft once more, so that we know it is you. You come back here with a code to scan.</p>
          <div className="flex flex-wrap items-center gap-3">
            <a href={CONFIRM_HREF} className={button}>
              Confirm with Microsoft
            </a>
            <ConfirmButton
              action={async () => {
                setByPassword(true);
                return startSetup();
              }}
              label="Use my service desk password instead"
            />
          </div>
        </>
      ) : canSeal ? (
        <ConfirmButton action={startSetup} label="Set up two-factor sign-in" variant="primary" />
      ) : (
        <p className="text-slate-600">Two-factor sign-in is not available yet: the server needs SETTINGS_SECRET_KEY. Ask your administrator.</p>
      )}
    </div>
  );
}
