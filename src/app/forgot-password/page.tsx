"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordReset } from "./actions";

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  return (
    <>
      <h1 className="text-[1.625rem] font-semibold tracking-[-0.03em] text-sd-title">Forgot your password?</h1>
      {state?.done ? (
        <p className="mt-4 text-sm text-slate-600">
          If an account exists for that address, we have emailed a reset link. It expires in one hour.
        </p>
      ) : (
        <form action={action} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-sd-title">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="username"
              className="mt-1.5 block min-h-11 w-full rounded-md border border-sd-input bg-white px-3.5 py-2.5 text-base text-sd-title focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 sm:text-sm"
            />
          </div>
          {state?.error ? (
            <p role="alert" className="text-sm text-red-600">
              {state.error}
            </p>
          ) : null}
          <button
            disabled={pending}
            className="min-h-11 w-full rounded-md bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
          >
            {pending ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}
      <Link href="/login" className="mt-5 block w-fit text-sm font-medium text-indigo-700 hover:underline">
        Back to sign in
      </Link>
    </>
  );
}
