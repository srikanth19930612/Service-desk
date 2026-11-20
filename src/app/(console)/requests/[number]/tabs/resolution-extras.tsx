"use client";

// Phase 248: the reference's Resolution form adds files to the request, a worklog logged with the
// resolution ("Add Worklog"), and "Save and Add To Solutions". The worklog's boxes appear only once
// it is ticked, so a closed form adds nothing hidden to the page.
import { useState } from "react";
import { FieldError } from "@/components/action-form";
import { FileDrop } from "@/components/file-drop";
import { Field, Input, Select } from "@/components/ui";

export function ResolutionExtras({ worklogTypes, canWriteSolution }: { worklogTypes: { value: string; label: string }[]; canWriteSolution: boolean }) {
  const [log, setLog] = useState(false);
  return (
    <div className="space-y-3">
      <Field label="Attachments" name="resolutionFiles" id="resolution-files">
        <FileDrop id="resolution-files" name="resolutionFiles" />
        <FieldError name="resolutionFiles" />
      </Field>
      <label className="flex items-center gap-2 text-[0.8125rem] text-sd-text">
        <input type="checkbox" name="addWorklog" checked={log} onChange={(e) => setLog(e.target.checked)} />
        Add worklog
      </label>
      {log ? (
        <fieldset className="grid gap-3 rounded-lg border border-sd-border p-3 sm:grid-cols-4">
          <legend className="px-1 text-[0.8125rem] font-semibold text-sd-text">Worklog</legend>
          <Field label="Hours" name="wlHours" id="wl-hours">
            <Input name="wlHours" id="wl-hours" type="number" min={0} step="any" placeholder="0" />
          </Field>
          <Field label="Minutes" name="wlMinutes" id="wl-minutes">
            <Input name="wlMinutes" id="wl-minutes" type="number" min={0} max={59} placeholder="0" />
            <FieldError name="wlMinutes" />
          </Field>
          <Field label="Worklog type" name="wlTypeId" id="wl-type">
            <Select name="wlTypeId" id="wl-type" options={worklogTypes} placeholder="— None —" />
          </Field>
          <Field label="Worklog description" name="wlDescription" id="wl-description">
            <Input name="wlDescription" id="wl-description" maxLength={5000} />
          </Field>
        </fieldset>
      ) : null}
      {canWriteSolution ? (
        <button type="submit" name="then" value="solution" className="rounded-md border border-sd-border bg-white px-3 py-1.5 text-[0.8125rem] font-medium text-sd-text hover:bg-slate-50">
          Save and add to solutions
        </button>
      ) : null}
    </div>
  );
}
