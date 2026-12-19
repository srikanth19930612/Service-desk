"use client";

import { useActionState } from "react";
import { useFieldErrorFocus } from "@/components/form-errors";
import { login } from "./actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState(login, undefined);
  const form = useFieldErrorFocus(state);

  return (
    <form ref={form} action={action} className="space-y-4" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div>
        <label htmlFor="email" className="block text-sm font-semibold text-sd-text">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          className="mt-1 block w-full rounded-[0.75rem] border border-sd-input bg-white px-3.5 py-2.5 text-sm text-sd-title focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15"
        />
        {state?.fieldErrors?.email ? (
          <p data-field-error="email" className="mt-1 text-xs text-red-600">{state.fieldErrors.email[0]}</p>
        ) : null}
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-semibold text-sd-text">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="mt-1 block w-full rounded-[0.75rem] border border-sd-input bg-white px-3.5 py-2.5 text-sm text-sd-title focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/15"
        />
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
        className="w-full rounded-[0.75rem] bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white shadow-[0_8px_18px_-8px_var(--color-indigo-500)] hover:bg-indigo-700 disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
