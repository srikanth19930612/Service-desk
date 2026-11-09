"use client";

import { startTransition, useActionState } from "react";
import { Button, FormError } from "@/components/ui";
import { importAssets, type ImportState } from "../actions";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importAssets, undefined);
  return (
    <div className="space-y-4">
      {/* Submitted by hand so the chosen file stays selected between "Check file" and "Import". */}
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
        <label htmlFor="file" className="block text-sm font-medium text-slate-700">
          CSV file
        </label>
        <input id="file" name="file" type="file" accept=".csv,text/csv" className="block text-sm" />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="acknowledge" className="h-4 w-4 rounded border-slate-300" />
          Ask assigned people to confirm receipt (sends one email per assigned asset)
        </label>
        <div className="flex gap-2">
          <Button type="submit" name="intent" value="check" variant="secondary" disabled={pending}>
            Check file
          </Button>
          <Button type="submit" name="intent" value="import" disabled={pending}>
            {pending ? "Working…" : "Import"}
          </Button>
        </div>
      </form>
      <FormError message={state?.error} />
      {state?.done ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          Imported {state.total} rows: {state.done.created} new, {state.done.updated} updated.
        </p>
      ) : null}
      {state?.rows?.length ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600">
            {state.error ? "Rows to fix" : `All ${state.total} rows look fine. Press Import to write them.`}
            {state.rows.length < (state.total ?? 0) && !state.error ? ` Showing the first ${state.rows.length}.` : ""}
          </p>
          <table className="min-w-full text-sm">
            <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
              <tr>
                <th className="px-4 py-2">Line</th>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Tag</th>
                <th className="px-4 py-2">Action</th>
                <th className="px-4 py-2">Problems</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.rows.map((r) => (
                <tr key={r.line}>
                  <td className="px-4 py-2 tabular-nums">{r.line}</td>
                  <td className="px-4 py-2">{r.name}</td>
                  <td className="px-4 py-2">{r.tag ?? "(new tag)"}</td>
                  <td className="px-4 py-2">{r.existing ? "Update" : "Add"}</td>
                  <td className="px-4 py-2 text-red-700">{r.errors.join(" ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
