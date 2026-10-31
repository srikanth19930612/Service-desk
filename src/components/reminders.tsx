import Link from "next/link";
import { DateTime } from "luxon";
import { ChevronDown, Pencil } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { listToolButton, rowIconLink } from "@/components/screens";
import { BulkForm } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { cx, Field, Input, Select, Table, Td } from "@/components/ui";
import { addRecordReminderAction, addReminderAction, bulkReminderAction, deleteReminderAction, updateReminderAction, type ReminderRecordKind } from "@/app/(console)/reminders/actions";
import { formatRef } from "@/lib/requests/ref";
import { EMAIL_BEFORE, emailBeforeLabel } from "@/lib/reminder-options";
import { formatDateTime, viewerTimeZone } from "@/lib/time";

type Settings = Parameters<typeof formatRef>[1];
type Prefixes = { problemPrefix: string; changePrefix: string; releasePrefix: string };
type Row = {
  id: string;
  note: string;
  remindAt: Date;
  emailBefore?: number | null;
  completedAt?: Date | null;
  request: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string } | null;
  problem?: { number: number; title: string } | null;
  change?: { number: number; title: string } | null;
  release?: { number: number; title: string } | null;
};

const localInput = (d: Date) => DateTime.fromJSDate(d).setZone(viewerTimeZone()).toFormat("yyyy-MM-dd'T'HH:mm");
const inAnHour = () => localInput(DateTime.now().plus({ hours: 1 }).startOf("minute").toJSDate());

/**
 * New reminder (about a record, or about nothing in particular), or editing one when
 * `reminder` is given. The reference's fields: Summary, Date, Email me before.
 */
export function ReminderForm({
  requestId = null,
  problemId = null,
  record = null,
  reminder = null,
  idPrefix = "reminder",
  defaultNote = "",
}: {
  requestId?: string | null;
  /** A reminder about a problem instead of a request. */
  problemId?: string | null;
  /** Or about any record. */
  record?: { kind: ReminderRecordKind; id: string } | null;
  reminder?: { id: string; note: string; remindAt: Date; emailBefore: number | null } | null;
  idPrefix?: string;
  defaultNote?: string;
}) {
  const action = reminder
    ? updateReminderAction.bind(null, reminder.id)
    : record
      ? addRecordReminderAction.bind(null, record.kind, record.id)
      : problemId
        ? addRecordReminderAction.bind(null, "problem", problemId)
        : addReminderAction.bind(null, requestId);
  return (
    <ActionForm action={action} submitLabel={reminder ? "Save" : "Remind me"} className="space-y-2">
      <Field label="Summary" name="note" id={`${idPrefix}-note`}>
        <Input id={`${idPrefix}-note`} name="note" maxLength={500} defaultValue={reminder?.note ?? defaultNote} />
        <FieldError name="note" />
      </Field>
      <Field label="Date" name="remindAt" id={`${idPrefix}-at`}>
        <Input id={`${idPrefix}-at`} name="remindAt" type="datetime-local" defaultValue={reminder ? localInput(reminder.remindAt) : inAnHour()} />
        <FieldError name="remindAt" />
      </Field>
      <Field label="Email me before" name="emailBefore" id={`${idPrefix}-email`} hint="Either way, your bell shows it when it is due.">
        <Select id={`${idPrefix}-email`} name="emailBefore" options={EMAIL_BEFORE.map((o) => ({ value: o.value, label: o.label }))} defaultValue={reminder?.emailBefore === null || reminder?.emailBefore === undefined ? "" : String(reminder.emailBefore)} />
        <FieldError name="emailBefore" />
      </Field>
    </ActionForm>
  );
}

/** A short list of open reminders (the Home widget and the Actions menus). */
export function ReminderList({ rows, settings, timeZone, showRequest = true }: { rows: Row[]; settings: Settings; timeZone?: string; showRequest?: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">No reminders waiting.</p>;
  const now = new Date().getTime();
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <div className="min-w-0">
            <div className="break-words">{r.note}</div>
            <div className="text-xs text-slate-500">
              {formatDateTime(r.remindAt, timeZone)}
              {r.remindAt.getTime() < now ? <span className="text-red-700"> · overdue</span> : null}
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

/**
 * The reference's list toolbar: New reminder, Delete, and "Modify reminder state to"
 * Completed / Open, acting on the rows ticked in `formId`.
 */
export function ReminderToolbar({ formId, newForm }: { formId: string; newForm?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {newForm ? (
        <details className="relative">
          <summary className={cx(listToolButton, "cursor-pointer list-none")}>New reminder</summary>
          <div className="absolute left-0 top-full z-30 mt-1 w-80 rounded-md border border-sd-border bg-white p-3 shadow-lg">{newForm}</div>
        </details>
      ) : null}
      <button type="submit" form={formId} name="op" value="delete" className={listToolButton}>
        Delete
      </button>
      <details className="relative">
        <summary className={cx(listToolButton, "inline-flex cursor-pointer list-none items-center gap-1")}>
          Modify reminder state to
          <ChevronDown className="h-3.5 w-3.5" aria-hidden />
        </summary>
        <div className="absolute left-0 top-full z-30 mt-1 flex w-40 flex-col rounded-md border border-sd-border bg-white py-1 shadow-lg">
          <button type="submit" form={formId} name="op" value="complete" className="px-3 py-1.5 text-left text-[0.8667rem] hover:bg-slate-100">
            Completed
          </button>
          <button type="submit" form={formId} name="op" value="reopen" className="px-3 py-1.5 text-left text-[0.8667rem] hover:bg-slate-100">
            Open
          </button>
        </div>
      </details>
    </div>
  );
}

const moduleOf = (r: Row) => (r.request ? (r.request.kind === "INCIDENT" ? "Incident" : "Service request") : r.problem ? "Problem" : r.change ? "Change" : r.release ? "Release" : "General");

/**
 * Reminders with tick boxes for the toolbar (its form is `formId`): Summary, Date, and on the
 * Home list Module and Link; the state, and an edit link where the person can edit them.
 */
export function ReminderTable({
  rows,
  settings,
  prefixes,
  formId,
  showRecord = true,
  portal = false,
  timeZone,
}: {
  rows: Row[];
  settings: Settings;
  prefixes: Prefixes;
  formId: string;
  showRecord?: boolean;
  /** The requester's own list: request links into the portal, no edit page. */
  portal?: boolean;
  timeZone?: string;
}) {
  const now = new Date().getTime();
  const link = (r: Row) =>
    r.request
      ? { href: `${portal ? "/portal/requests" : "/requests"}/${r.request.number}`, title: r.request.subject, ref: formatRef(r.request, settings) }
      : r.problem
        ? { href: `/problems/${r.problem.number}`, title: r.problem.title, ref: `${prefixes.problemPrefix}${r.problem.number}` }
        : r.change
          ? { href: `/changes/${r.change.number}`, title: r.change.title, ref: `${prefixes.changePrefix}${r.change.number}` }
          : r.release
            ? { href: `/releases/${r.release.number}`, title: r.release.title, ref: `${prefixes.releasePrefix}${r.release.number}` }
            : null;
  const head = [
    <SelectAll key="all" name="ids" form={formId} label="Select all reminders" />,
    "Summary",
    "Date",
    ...(showRecord ? ["Module", "Link"] : []),
    "Email me before",
    "State",
  ];
  return (
    <>
      <BulkForm id={formId} action={bulkReminderAction} confirm={{ delete: "Delete the selected reminders?" }} />
      <Table flush head={head} empty="No reminders found in this view.">
        {rows.map((r) => {
          const target = link(r);
          const overdue = !r.completedAt && r.remindAt.getTime() < now;
          return (
            <tr key={r.id}>
              <Td className="w-[1%] whitespace-nowrap">
                <div className="flex items-center gap-1">
                  <input type="checkbox" form={formId} name="ids" value={r.id} aria-label={`Select reminder: ${r.note.slice(0, 60)}`} className="mr-1 h-4 w-4 accent-indigo-600" />
                  {!portal ? (
                    <Link href={`/reminders/${r.id}`} aria-label={`Edit reminder: ${r.note.slice(0, 60)}`} title="Edit" className={rowIconLink}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Link>
                  ) : null}
                </div>
              </Td>
              <Td className={cx("break-words", r.completedAt && "text-sd-muted line-through decoration-slate-300")}>{r.note}</Td>
              <Td className={cx("whitespace-nowrap", overdue && "text-red-700")}>{formatDateTime(r.remindAt, timeZone)}</Td>
              {showRecord ? (
                <>
                  <Td>{moduleOf(r)}</Td>
                  <Td className="whitespace-nowrap">
                    {target ? (
                      <Link href={target.href} title={target.title} className="text-indigo-700 hover:underline">
                        {target.ref}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </Td>
                </>
              ) : null}
              <Td className="whitespace-nowrap">{emailBeforeLabel(r.emailBefore ?? null)}</Td>
              <Td className="whitespace-nowrap">{r.completedAt ? "Completed" : overdue ? "Open (overdue)" : "Open"}</Td>
            </tr>
          );
        })}
      </Table>
    </>
  );
}

/** The Reminders tab of a request, problem, change or release: the person's own reminders about it. */
export async function RecordReminders({ kind, recordId, userId }: { kind: ReminderRecordKind; recordId: string; userId: string }) {
  const { myReminders } = await import("@/lib/reminders");
  const { getSetting } = await import("@/lib/settings");
  const about = kind === "request" ? { requestId: recordId } : kind === "problem" ? { problemId: recordId } : kind === "change" ? { changeId: recordId } : { releaseId: recordId };
  const [rows, settings, itsm] = await Promise.all([myReminders(userId, { ...about, state: "all" }), getSetting("requests"), getSetting("itsm")]);
  const formId = `${kind}-reminders`;
  return (
    <div className="rounded-lg border border-sd-border bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sd-border px-4 py-2">
        <h2 className="text-[0.8667rem] font-semibold text-sd-title">Reminders</h2>
        <ReminderToolbar formId={formId} newForm={<ReminderForm record={{ kind, id: recordId }} idPrefix={`${kind}-tab-reminder`} defaultNote="Follow up" />} />
      </div>
      <ReminderTable rows={rows} settings={settings} prefixes={itsm} formId={formId} showRecord={false} />
      <p className="px-4 py-2 text-[0.8rem] text-sd-muted">Only you see your reminders.</p>
    </div>
  );
}
