// Phase 194: the Attachments box of a record's new and edit forms (problems, changes, releases,
// projects, milestones and every kind of task), as the reference's forms have it: drag files on
// or pick them, and on an edit form tick the files already there to remove them on save. The
// action reads "files" and "removeFiles" (src/lib/record-attachments.ts, formFiles/formRemovals).
import { Paperclip } from "lucide-react";
import { FieldError } from "@/components/action-form";
import { FileDrop } from "@/components/file-drop";
import { cx } from "@/components/ui";

export type FormFile = { id: string; fileName: string; size: number };

const kb = (size: number) => `${Math.max(1, Math.round(size / 1024))} KB`;

export function FormAttachments({ idPrefix = "", existing = [], className }: { idPrefix?: string; existing?: FormFile[]; className?: string }) {
  return (
    <fieldset className={cx("space-y-1.5", className)}>
      <legend className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-sd-text">
        <Paperclip className="h-3.5 w-3.5" aria-hidden />
        Attachments
      </legend>
      {existing.length ? (
        <ul aria-label="Files on this record" className="space-y-1 text-[0.8667rem]">
          {existing.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <a href={`/attachments/${f.id}`} className="truncate text-indigo-700 hover:underline" title={f.fileName}>
                {f.fileName}
              </a>
              <span className="text-xs text-slate-500">{kb(f.size)}</span>
              <label className="flex items-center gap-1.5 text-xs text-sd-text">
                <input type="checkbox" name="removeFiles" value={f.id} aria-label={`Remove ${f.fileName}`} className="h-3.5 w-3.5 rounded border-sd-input accent-indigo-600" />
                Remove
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      <FileDrop id={`${idPrefix}form-files`} ariaLabel="Attachments" />
      <FieldError name="files" />
    </fieldset>
  );
}
