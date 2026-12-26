"use client";

import { startTransition, useActionState } from "react";
import { Button, FormError } from "@/components/ui";
import { importWizard, type WizardState } from "./actions";

/** What a row does, in words. Rows of the older imports are only added or updated. */
const DOES = { ADD: "Add", UPDATE: "Update", SAME: "No change", SKIP: "Left out" } as const;

export function WizardForm({ module, excel }: { module: string; excel: boolean }) {
  const [state, action, pending] = useActionState<WizardState, FormData>(importWizard, undefined);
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
        <input type="hidden" name="module" value={module} />
        <label htmlFor="wizard-file" className="block text-sm font-medium text-slate-700">
          {excel ? "Excel or CSV file" : "CSV file"}
        </label>
        <input
          id="wizard-file"
          name="file"
          type="file"
          accept={excel ? ".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : ".csv,text/csv"}
          className="block max-w-full text-sm"
        />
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
          Imported {state.total} rows: {state.done.created} new, {state.done.updated} updated{state.done.skipped === undefined ? "" : `, ${state.done.skipped} left out`}.
        </p>
      ) : null}
      {state?.summary?.length ? (
        <div role="status" className="space-y-1 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          <p className="font-medium">{state.done ? "What was done" : "What the import would do. Nothing is written yet."}</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {state.summary.map((s) => (
              <li key={s}>{s}</li>
            ))}
            {state.sheet ? <li>Read from the sheet {state.sheet}.</li> : null}
            {state.unread?.length ? <li>Columns not read: {state.unread.join(", ")}</li> : null}
          </ul>
        </div>
      ) : null}
      {state?.rows?.length ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600">
            {state.error ? "Rows to fix" : state.summary ? "Rows left out come first. Press Import to write the others." : `All ${state.total} rows look fine. Press Import to write them.`}
            {state.rows.length < (state.total ?? 0) && !state.error ? ` Showing the first ${state.rows.length}.` : ""}
          </p>
          <table className="min-w-full text-sm">
            <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
              <tr>
                <th className="px-4 py-2">Line</th>
                <th className="px-4 py-2">Record</th>
                <th className="px-4 py-2">Action</th>
                <th className={state.summary ? "hidden px-4 py-2 sm:table-cell" : "px-4 py-2"}>{state.summary ? "Details" : "Problems"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.rows.map((r) => (
                <tr key={r.line}>
                  <td className="px-4 py-2 tabular-nums">{r.line}</td>
                  <td className="px-4 py-2">
                    {r.label}
                    {/* A phone has no room for the last column: the reason stands under the name. */}
                    {r.state ? <span className={`mt-1 block sm:hidden ${r.state === "SKIP" ? "text-red-700" : "text-slate-600"}`}>{r.note}</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{r.state ? DOES[r.state] : r.existing ? "Update" : "Add"}</td>
                  {r.state ? <td className={`hidden px-4 py-2 sm:table-cell ${r.state === "SKIP" ? "text-red-700" : "text-slate-600"}`}>{r.note}</td> : <td className="px-4 py-2 text-red-700">{r.errors.join(" ")}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
