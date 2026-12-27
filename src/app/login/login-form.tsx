"use client";

import { useActionState, useState } from "react";
import { useFieldErrorFocus } from "@/components/form-errors";
import { login } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  const form = useFieldErrorFocus(state);
  const [shown, setShown] = useState(false);

  return (
    <form ref={form} action={action} className="space-y-4" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div>
        <label htmlFor="email" className="block text-sm font-semibold text-sd-title">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          className="mt-1.5 block min-h-11 w-full rounded-lg border border-sd-input bg-white px-3.5 py-2.5 text-base text-sd-title focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 sm:text-sm"
        />
        {state?.fieldErrors?.email ? (
          <p data-field-error="email" className="mt-1 text-xs text-red-600">{state.fieldErrors.email[0]}</p>
        ) : null}
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-semibold text-sd-title">
          Password
        </label>
        <div className="relative mt-1.5">
          <input
            id="password"
            name="password"
            type={shown ? "text" : "password"}
            autoComplete="current-password"
            required
            className="block min-h-11 w-full rounded-lg border border-sd-input bg-white pl-3.5 pr-16 py-2.5 text-base text-sd-title focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 sm:text-sm"
          />
          <button type="button" aria-pressed={shown} aria-controls="password" onClick={() => setShown(!shown)} className="absolute inset-y-0 right-0 rounded-lg px-3.5 text-sm font-medium text-indigo-700 hover:underline">
            {shown ? "Hide" : "Show"}
          </button>
        </div>
        {state?.fieldErrors?.password ? (
          <p data-field-error="password" className="mt-1 text-xs text-red-600">{state.fieldErrors.password[0]}</p>
        ) : null}
      </div>
      {state?.error ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
