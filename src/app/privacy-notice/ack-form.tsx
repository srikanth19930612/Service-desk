"use client";

import { useActionState } from "react";
import { acknowledgePrivacyNotice } from "./actions";

/** Phase 418: the tick box and button under the notice, for someone who still has to acknowledge it. */
export function AckForm() {
  const [state, action, pending] = useActionState(acknowledgePrivacyNotice, undefined);
  return (
    <form action={action} className="mt-6 space-y-3 border-t border-slate-200 pt-5">
      <label className="flex items-start gap-2 text-sm text-slate-800">
        <input type="checkbox" name="read" className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600" />
        I have read this notice
      </label>
      {state?.error ? (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      ) : null}
      <button disabled={pending} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
        Continue
      </button>
    </form>
  );
}