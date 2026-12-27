"use client";

import { startTransition, useActionState } from "react";
import { Button, FormError } from "@/components/ui";
import { importCredentialsAction, type VaultImportState } from "./actions";

export function VaultImportForm({ unlocked }: { unlocked: boolean }) {
  const [state, action, pending] = useActionState<VaultImportState, FormData>(importCredentialsAction, undefined);
  return (
    <div className="space-y-4">
      {/* Submitted by hand so the chosen file stays selected between "Check file" and "Add". */}
      <form
        action={action}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement ? submitter : undefined);
          startTransition(() => action(data));
        }}
        className="space-y-3"
      >
        <label htmlFor="vault-file" className="block text-sm font-medium text-slate-700">
          CSV file
        </label>
        <input id="vault-file" name="file" type="file" accept=".csv,text/csv" className="block text-sm" />
        <div className="flex gap-2">
          <Button type="submit" name="intent" value="check" variant="secondary" disabled={pending || !unlocked}>
            Check file
          </Button>
          <Button type="submit" name="intent" value="import" disabled={pending || !unlocked}>
            {pending ? "Working…" : "Add the logins"}
          </Button>
        </div>
        {!unlocked ? <p className="text-xs text-sd-muted">Unlock the vault above first.</p> : null}
      </form>
      <FormError message={state?.error} />
      {state?.done ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          Added {state.done.added} login{state.done.added === 1 ? "" : "s"}; every password is sealed.
          {state.done.kept ? ` ${state.done.kept} already kept ${state.done.kept === 1 ? "was" : "were"} left as ${state.done.kept === 1 ? "it is" : "they are"}.` : ""} Now delete the file from your computer and
          empty the recycle bin.
        </p>
      ) : null}
      {state?.rows?.length ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600" role="status">
            {state.error
              ? "Rows to fix"
              : `All ${state.total} rows look fine: ${state.toAdd} to add${state.kept ? `, ${state.kept} already kept (left as they are)` : ""}. Press “Add the logins” to write them.`}
            {state.rows.length < (state.total ?? 0) && !state.error ? ` Showing the first ${state.rows.length}.` : ""}
          </p>
          <table className="min-w-full text-sm">
            <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
              <tr>
                <th className="px-4 py-2">Line</th>
                <th className="px-4 py-2">System</th>
                <th className="px-4 py-2">Kind</th>
                <th className="px-4 py-2">Customer and site</th>
                <th className="px-4 py-2">Host name</th>
                <th className="px-4 py-2">Address</th>
                <th className="px-4 py-2">User name</th>
                <th className="px-4 py-2">Password</th>
                <th className="px-4 py-2">Action</th>
                <th className="px-4 py-2">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.rows.map((r) => (
                <tr key={r.line}>
                  <td className="px-4 py-2 tabular-nums">{r.line}</td>
                  <td className="px-4 py-2">{r.systemName}</td>
                  <td className="px-4 py-2">{r.kind}</td>
                  <td className="px-4 py-2">{[r.customer, r.site].filter((v, i, all) => v && all.indexOf(v) === i).join(" / ")}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{r.hostname}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{r.address}</td>
                  <td className="px-4 py-2">{r.username}</td>
                  <td className="px-4 py-2 text-sd-muted">••••••••</td>
                  <td className="px-4 py-2 whitespace-nowrap">{r.action}</td>
                  <td className="px-4 py-2">
                    <span className="text-red-700">{r.problems.join(" ")}</span>
                    {r.problems.length && r.remarks.length ? " " : ""}
                    <span className="text-sd-muted">{r.remarks.join(" ")}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}