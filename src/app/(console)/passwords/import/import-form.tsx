"use client";

import { startTransition, useActionState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button, FormError } from "@/components/ui";
import type { VaultImportPreview } from "@/lib/vault/import";
import { importCredentialsAction, type VaultImportState } from "./actions";

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const lineKey = (r: VaultImportPreview) => `${r.sheet}|${r.line}`;

export function VaultImportForm({ unlocked }: { unlocked: boolean }) {
  const [state, action, pending] = useActionState<VaultImportState, FormData>(importCredentialsAction, undefined);
  const checked = state?.toAdd !== undefined;
  const several = Boolean(state?.rows?.some((r) => r.sheet));
  return (
    /* Submitted by hand so the chosen file stays selected between "Check the file" and "Add". */
    <form
      action={action}
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement ? submitter : undefined);
        startTransition(() => action(data));
      }}
      className="space-y-4"
    >
      <div className="max-w-3xl space-y-4">
        <div>
          <label htmlFor="vault-file" className="flex items-center gap-2 text-[0.8125rem] font-semibold text-sd-text">
            <FileSpreadsheet aria-hidden className="h-4 w-4 text-indigo-600" />
            The filled-in format (.xlsx)
          </label>
          <input id="vault-file" name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="mt-2 block w-full rounded border border-dashed border-sd-input bg-slate-50 p-2.5 text-sm text-sd-text file:mr-3 file:cursor-pointer file:rounded file:border file:border-solid file:border-sd-input file:bg-white file:px-3 file:py-1.5 file:text-[0.8125rem] file:font-semibold file:text-sd-title hover:file:bg-slate-100" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" name="intent" value="check" variant={checked ? "secondary" : "primary"} disabled={pending || !unlocked}>
            {pending ? "Working…" : "Check the file"}
          </Button>
          {unlocked ? <span className="text-xs text-sd-muted">Nothing is stored until you press Add.</span> : <span className="text-xs text-amber-700">Type your 6-digit code above first.</span>}
        </div>
      </div>

      <FormError message={state?.error} />
      {state?.notes?.length ? (
        <ul className="max-w-3xl list-inside list-disc rounded-md border border-sd-border bg-white px-3 py-2.5 text-[0.8125rem] text-sd-text" data-notes>
          {state.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}

      {state?.done ? (
        <p role="status" className="max-w-3xl rounded-md border border-green-200 bg-green-50 px-3 py-2.5 text-[0.875rem] text-green-800">
          <strong className="font-semibold">Added {n(state.done.added, "password")}.</strong>
          {state.done.changed ? ` ${n(state.done.changed, "password")} changed to the one in the file.` : ""}
          {state.done.kept ? ` ${state.done.kept} already here, left as ${state.done.kept === 1 ? "it was" : "they were"}.` : ""}
          {state.done.left ? ` ${n(state.done.left, "line")} left out, listed below: correct ${state.done.left === 1 ? "it" : "them"} in Excel and upload the file again.` : " Now delete the Excel file from your computer and empty the recycle bin."}
        </p>
      ) : null}

      {checked ? (
        <div className="max-w-3xl rounded-md border border-sd-border bg-white px-4 py-3" role="status" data-checked>
          <p className="text-[0.875rem] text-sd-text">
            <strong className="font-semibold text-sd-title">{n(state!.toAdd!, "password")} to add.</strong>
            {state!.kept ? ` ${state!.kept} already here with the same password.` : ""}
            {state!.differ ? ` ${state!.differ} already here with another password: tick the ones where the file is right.` : ""}
            {state!.bad ? ` ${n(state!.bad, "line")} with a problem, left out until corrected.` : ""}
          </p>
          <Button type="submit" name="intent" value="import" disabled={pending || !unlocked || (!state!.toAdd && !state!.differ)} className="mt-3">
            {pending ? "Working…" : state!.toAdd ? `Add ${n(state!.toAdd, "password")}` : "Use the ticked passwords"}
          </Button>
        </div>
      ) : null}

      {state?.rows?.length ? (
        <div className="overflow-x-auto rounded border border-sd-border">
          <table className="min-w-full text-[0.8125rem]">
            <thead className="border-b border-sd-border bg-sd-canvas text-left text-xs font-semibold text-sd-muted">
              <tr>
                {[several ? "Sheet and line" : "Line", "What happens", "Name", "Type", "Site", "Host name", "IP address", "User name"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-2.5 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-sd-border">
              {state.rows.map((r) => (
                <tr key={lineKey(r)} data-line={lineKey(r)} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums">{r.sheet ? `${r.sheet}, ${r.line}` : r.line}</td>
                  <td className="min-w-56 px-4 py-2">
                    {r.problems.length ? (
                      <span className="text-red-700">{r.problems.join(" ")}</span>
                    ) : r.differs ? (
                      <label className="flex items-start gap-2 text-amber-800">
                        <input type="checkbox" name="use" value={lineKey(r)} className="mt-0.5 h-4 w-4 accent-indigo-600" />
                        <span>Another password is kept for this one. Tick to use the one in the file; the other goes to Previous.</span>
                      </label>
                    ) : (
                      <span className={r.action === "Add" ? "font-semibold text-green-700" : "text-sd-muted"}>{r.action}</span>
                    )}
                    {r.remarks.length ? <span className="block text-sd-muted">{r.remarks.join(" ")}</span> : null}
                  </td>
                  <td className="min-w-36 px-4 py-2 font-semibold text-sd-title">{r.systemName}</td>
                  <td className="whitespace-nowrap px-4 py-2">{r.kind}</td>
                  <td className="min-w-44 px-4 py-2">
                    {r.site || "—"}
                    {r.customer && r.customer !== r.site ? <span className="block text-xs text-sd-muted">{r.customer}</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{r.hostname}</td>
                  <td className="whitespace-nowrap px-4 py-2">{r.address}</td>
                  <td className="px-4 py-2">{r.username}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!state.done && state.rows.length < (state.total ?? 0) ? <p className="border-t border-sd-border px-4 py-2 text-xs text-sd-muted">The first {state.rows.length} of {state.total} lines are shown.</p> : null}
        </div>
      ) : null}
    </form>
  );
}
