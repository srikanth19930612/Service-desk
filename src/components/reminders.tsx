import Link from "next/link";
import { DateTime } from "luxon";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input } from "@/components/ui";
import { addProblemReminderAction, addRecordReminderAction, addReminderAction, deleteReminderAction } from "@/app/(console)/reminders/actions";
import { formatRef } from "@/lib/requests/ref";
import { appTimeZone, formatDateTime } from "@/lib/time";

type Settings = Parameters<typeof formatRef>[1];
type Row = {
  id: string;
  note: string;
  remindAt: Date;
  request: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string } | null;
  problem?: { number: number; title: string } | null;
  change?: { number: number; title: string } | null;
  release?: { number: number; title: string } | null;
};

const inAnHour = () => DateTime.now().setZone(appTimeZone()).plus({ hours: 1 }).startOf("minute").toFormat("yyyy-MM-dd'T'HH:mm");

export function ReminderForm({
  requestId = null,
  problemId = null,
  record = null,
  idPrefix = "reminder",
  defaultNote = "",
}: {
  requestId?: string | null;
  /** A reminder about a problem instead of a request. */
  problemId?: string | null;
  /** Or about a change or release. */
  record?: { kind: "change" | "release"; id: string } | null;
  idPrefix?: string;
  defaultNote?: string;
}) {
  const action = record
    ? addRecordReminderAction.bind(null, record.kind, record.id)
    : problemId
      ? addProblemReminderAction.bind(null, problemId)
      : addReminderAction.bind(null, requestId);
  return (
    <ActionForm action={action} submitLabel="Remind me" className="space-y-2">
      <Field label="Remind me about" name="note" id={`${idPrefix}-note`}>
        <Input id={`${idPrefix}-note`} name="note" maxLength={500} defaultValue={defaultNote} />
        <FieldError name="note" />
      </Field>
      <Field label="When" name="remindAt" id={`${idPrefix}-at`}>
        <Input id={`${idPrefix}-at`} name="remindAt" type="datetime-local" defaultValue={inAnHour()} />
        <FieldError name="remindAt" />
      </Field>
    </ActionForm>
  );
}

export function ReminderList({ rows, settings, timeZone, showRequest = true }: { rows: Row[]; settings: Settings; timeZone?: string; showRequest?: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">No reminders waiting.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div className="min-w-0">
            <div className="break-words">{r.note}</div>
            <div className="text-xs text-slate-500">
              {formatDateTime(r.remindAt, timeZone)}
              {showRequest && r.request ? (
                <>
                  {" · "}
                  <Link href={`/requests/${r.request.number}`} className="text-indigo-700 hover:underline">
                    {formatRef(r.request, settings)}
                  </Link>
                </>
              ) : null}
              {showRequest && r.problem ? (
                <>
                  {" · "}
                  <Link href={`/problems/${r.problem.number}`} className="text-indigo-700 hover:underline">
                    Problem #{r.problem.number}
                  </Link>
                </>
              ) : null}
              {showRequest && r.change ? (
                <>
                  {" · "}
                  <Link href={`/changes/${r.change.number}`} className="text-indigo-700 hover:underline">
                    Change #{r.change.number}
                  </Link>
                </>
              ) : null}
              {showRequest && r.release ? (
                <>
                  {" · "}
                  <Link href={`/releases/${r.release.number}`} className="text-indigo-700 hover:underline">
                    Release #{r.release.number}
                  </Link>
                </>
              ) : null}
            </div>
          </div>
          <ConfirmButton action={deleteReminderAction.bind(null, r.id)} label="Remove" variant="ghost" />
        </li>
      ))}
    </ul>
  );
}

/** The Reminders tab of a change or release: the person's own reminders about it, and a form. */
export async function RecordReminders({ kind, recordId, userId }: { kind: "change" | "release"; recordId: string; userId: string }) {
  const { myReminders } = await import("@/lib/reminders");
  const { getSetting } = await import("@/lib/settings");
  const [rows, settings] = await Promise.all([myReminders(userId, kind === "change" ? { changeId: recordId } : { releaseId: recordId }), getSetting("requests")]);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-lg border border-sd-border bg-white p-4">
        <h2 className="mb-2 text-[0.8667rem] font-semibold text-sd-title">Your reminders about this {kind}</h2>
        <ReminderList rows={rows} settings={settings} showRequest={false} />
      </div>
      <div className="rounded-lg border border-sd-border bg-white p-4">
        <h2 className="mb-2 text-[0.8667rem] font-semibold text-sd-title">Add a reminder</h2>
        <ReminderForm record={{ kind, id: recordId }} idPrefix={`${kind}-reminder`} defaultNote="Follow up" />
      </div>
    </div>
  );
}
