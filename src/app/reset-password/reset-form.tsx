"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFieldErrorFocus } from "@/components/form-errors";
import { resetPassword } from "./actions";

/**
 * SEC-27: the link's token sits after "#", which browsers never send to the server. It is read
 * here once the page is open, kept in the form, and cleared from the address bar and history,
 * together with any "?token=" of an older link.
 */
export function ResetForm({ legacyToken }: { legacyToken: string | null }) {
  const [state, action, pending] = useActionState(resetPassword, undefined);
  const form = useFieldErrorFocus(state);
  const router = useRouter();
  // undefined: not read yet (on the server, and before the browser has run this).
  const [token, setToken] = useState<string | null | undefined>(undefined);
  // Read once: clearing an older link's query renders the page again without it.
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("token");
    setToken(fromLink || legacyToken || null);
    // The form posts to the router's own copy of the address, which history.replaceState does not
    // change: an older link's "?token=" is cleared through the router, or the post would carry it.
    if (window.location.search) router.replace(window.location.pathname, { scroll: false });
    else if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, [legacyToken, router]);

  // Until the router's address has lost an older link's "?token=", the form is not shown: it would post there.
  const params = useSearchParams();
  if (token === undefined || params.has("token")) return <p className="mt-4 text-sm text-slate-500">Opening the link…</p>;
  if (token === null) return <p className="mt-4 text-sm text-red-600">This link is missing its token.</p>;
  return (
    <form ref={form} action={action} className="mt-6 space-y-4">
      <input type="hidden" name="token" value={token} />
      <div>
        <label htmlFor="password" className="block text-sm font-semibold text-sd-title">
          New password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {state?.fieldErrors?.password?.map((e) => (
          <p key={e} data-field-error="password" className="mt-1 text-xs text-red-600">
            {e}
          </p>
        ))}
      </div>
      <div>
        <label htmlFor="confirm" className="block text-sm font-semibold text-sd-title">
          Confirm password
        </label>
        <input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        {state?.fieldErrors?.confirm ? (
          <p data-field-error="confirm" className="mt-1 text-xs text-red-600">{state.fieldErrors.confirm[0]}</p>
        ) : null}
      </div>
      {state?.error ? (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      ) : null}
      <button
        disabled={pending}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}
