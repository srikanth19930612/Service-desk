import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ReminderForm, ReminderList } from "@/components/reminders";
import { Field, Input, Textarea } from "@/components/ui";
import { convertAction, duplicateAction, forwardAction } from "./tool-actions";

/** Less frequent request actions, folded into one menu so the header stays short. */
export function MoreActions({
  request,
  canEdit,
  canCreate,
  reminders,
  settings,
  timeZone,
}: {
  request: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST" };
  canEdit: boolean;
  canCreate: boolean;
  reminders: Parameters<typeof ReminderList>[0]["rows"];
  settings: Parameters<typeof ReminderList>[0]["settings"];
  timeZone?: string;
}) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
        More actions{reminders.length ? ` · ${reminders.length} reminder${reminders.length === 1 ? "" : "s"}` : ""}
      </summary>
      <div className="absolute right-0 z-20 mt-1 max-h-[80vh] w-[min(20rem,calc(100vw-2rem))] space-y-3 overflow-y-auto rounded-md border border-slate-200 bg-white p-3 shadow-lg">
        <div className="flex flex-wrap gap-2">
          <Link href={`/print/requests/${request.number}`} target="_blank" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
            Print
          </Link>
          {canCreate ? <ConfirmButton action={duplicateAction.bind(null, request.id)} label="Duplicate" confirm="Create a copy of this request?" /> : null}
          {canEdit ? (
            <ConfirmButton
              action={convertAction.bind(null, request.id)}
              label={request.kind === "INCIDENT" ? "Convert to service request" : "Convert to incident"}
              confirm="Convert this request? Its reference changes and its SLA is matched again."
            />
          ) : null}
        </div>
        {canEdit ? (
          <ActionForm action={forwardAction.bind(null, request.id)} submitLabel="Forward" className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-xs text-slate-500">Forward sends the description and public conversation, never internal notes or files.</p>
            <Field label="Forward to" name="to" id="forward-to">
              <Input id="forward-to" name="to" placeholder="name@example.com, …" />
              <FieldError name="to" />
            </Field>
            <Field label="Note to include (optional)" name="note" id="forward-note">
              <Textarea id="forward-note" name="note" rows={2} />
            </Field>
          </ActionForm>
        ) : null}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <ReminderForm requestId={request.id} idPrefix="request-reminder" defaultNote="Follow up" />
          {reminders.length ? <ReminderList rows={reminders} settings={settings} timeZone={timeZone} showRequest={false} /> : null}
        </div>
      </div>
    </details>
  );
}
