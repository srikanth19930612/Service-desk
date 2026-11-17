// Phase 179: a problem's, change's, release's or project's files (Phase 181: a milestone's or a
// project task's too), in the side panel as the reference shows them: each one to download,
// removed after asking (for people who may edit the record), and the drop box to attach more.
// Phase 203: a release's stage and Planning boxes (ReleaseFileBox) list and take their own files.
import { Paperclip } from "lucide-react";
import { ActionForm, ConfirmButton } from "@/components/action-form";
import { FileDrop } from "@/components/file-drop";
import { byteSize } from "@/lib/monitoring/checks";
import { countRecordFiles, MAX_RECORD_FILES, recordAttachments, type AttachmentKind } from "@/lib/record-attachments";
import { boxName, type FileBox } from "@/lib/stage-file-boxes";
import { formatDateTime } from "@/lib/time";
import { attachBoxFilesAction, attachFilesAction, removeAttachmentAction } from "@/app/(console)/attachment-actions";

type Listed = Awaited<ReturnType<typeof recordAttachments>>;

function FileList({ files, canEdit }: { files: Listed; canEdit: boolean }) {
  return files.length ? (
    <ul aria-label="Attached files" className="mb-3 space-y-1.5 text-sm">
      {files.map((f) => (
        <li key={f.id} className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <a href={`/attachments/${f.id}`} className="block truncate text-indigo-700 hover:underline" title={f.fileName}>
              {f.fileName}
            </a>
            <span className="text-xs text-sd-muted">
              {byteSize(f.size)} · {f.uploadedBy?.name ?? "Someone"} · {formatDateTime(f.createdAt)}
            </span>
          </div>
          {canEdit ? (
            <ConfirmButton action={removeAttachmentAction.bind(null, f.id)} label="Remove" variant="ghost" ariaLabel={`Remove attachment ${f.fileName}`} confirm="Do you want to delete the attachment?" />
          ) : null}
        </li>
      ))}
    </ul>
  ) : (
    <p className="mb-3 text-sm text-sd-muted">No files attached.</p>
  );
}

export async function RecordAttachments({ kind, recordId, canEdit }: { kind: AttachmentKind; recordId: string; canEdit: boolean }) {
  // The record's own files; the cap counts every file it keeps (a release's boxes too).
  const [files, total] = await Promise.all([recordAttachments(kind, recordId), countRecordFiles(kind, recordId)]);
  return (
    <section aria-labelledby={`att-${recordId}`} className="rounded-xl bg-white p-4 shadow-card">
      <h2 id={`att-${recordId}`} className="mb-2 flex items-center gap-1.5 text-[0.75rem] font-semibold uppercase tracking-[0.08em] text-sd-muted">
        <Paperclip className="h-3.5 w-3.5" aria-hidden />
        Attachments <span className="tabular-nums">({files.length})</span>
      </h2>
      <FileList files={files} canEdit={canEdit} />
      {canEdit && total < MAX_RECORD_FILES ? (
        <ActionForm action={attachFilesAction.bind(null, kind, recordId)} submitLabel="Attach" className="space-y-2">
          <FileDrop id={`attach-${recordId}`} ariaLabel="Files to attach" />
        </ActionForm>
      ) : null}
    </section>
  );
}

/** Phases 203 and 204: one of a release's or change's boxes ("Testing: Test cases"), with its files and its own drop box. */
export async function StageFileBox({ recordId, box, canEdit }: { recordId: string; box: FileBox; canEdit: boolean }) {
  const [files, total] = await Promise.all([recordAttachments(box.kind, recordId, box.slot), canEdit ? countRecordFiles(box.kind, recordId) : 0]);
  const key = `${recordId}-${box.slot.replace(/\W+/g, "-")}`;
  const name = boxName(box);
  return (
    <section aria-label={name} data-box={box.slot} className="rounded-md border border-sd-border p-3">
      <h4 className="mb-2 flex items-center gap-1.5 text-[0.8rem] font-semibold text-sd-title">
        <Paperclip className="h-3.5 w-3.5 text-sd-muted" aria-hidden />
        {box.label} <span className="tabular-nums text-sd-muted">({files.length})</span>
      </h4>
      <FileList files={files} canEdit={canEdit} />
      {canEdit && total < MAX_RECORD_FILES ? (
        <ActionForm action={attachBoxFilesAction.bind(null, box.kind, recordId, box.slot)} submitLabel="Attach" className="space-y-2">
          <FileDrop id={`attach-${key}`} ariaLabel={`Files to attach to ${name}`} />
        </ActionForm>
      ) : null}
    </section>
  );
}
