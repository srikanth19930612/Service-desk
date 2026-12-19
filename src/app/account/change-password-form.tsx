"use client";

import { useActionState } from "react";
import { useFieldErrorFocus } from "@/components/form-errors";
import { changePassword } from "./actions";

const FIELDS = [
  { name: "current", label: "Current password", autoComplete: "current-password" },
  { name: "password", label: "New password", autoComplete: "new-password" },
  { name: "confirm", label: "Confirm new password", autoComplete: "new-password" },
] as const;

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  const form = useFieldErrorFocus(state);
  return (
    <form ref={form} action={action} className="max-w-sm space-y-4">
      {FIELDS.map((f) => (
        <div key={f.name}>
          <label htmlFor={f.name} className="block text-sm font-medium text-slate-700">
            {f.label}
          </label>
          <input
            id={f.name}
            name={f.name}
            type="password"
            autoComplete={f.autoComplete}
            required
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          {state?.fieldErrors?.[f.name]?.map((e) => (
            <p key={e} data-field-error={f.name} className="mt-1 text-xs text-red-600">
              {e}
            </p>
          ))}
        </div>
      ))}
      {state?.ok ? (
        <p role="status" className="text-sm text-green-700">
          Password changed. Other sessions were signed out.
        </p>
      ) : null}
      <button
        disabled={pending}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
