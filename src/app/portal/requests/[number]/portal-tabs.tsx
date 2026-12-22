// The requester layout's Tasks, Checklists, Reminders, Announcements and History tabs on the
// portal's request page. Read-only views of their own (never the console's tabs): only what a
// requester may see, with no technician actions.
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Select, Table, Td, Textarea } from "@/components/ui";
import { deleteReminderAction } from "@/app/(console)/reminders/actions";
import { TASK_STATUS_LABEL } from "@/lib/activities";
import { db } from "@/lib/db";
import type { PortalProperty } from "@/lib/portal-request-page";
import { requesterAnnouncements, requesterHistoryOf, requesterTasks } from "@/lib/portal-request-tabs";
import { EMAIL_BEFORE } from "@/lib/reminder-options";
import { parseItems } from "@/lib/requests/checklists";
import { formatDateTime } from "@/lib/time";
import { historyDate } from "@/lib/history-values";
import { escalationRecords } from "@/lib/requests/escalation-history";
import { ESCALATION_REASON_MAX } from "@/lib/requests/escalations";
import { portalEscalate, portalReminder } from "../../actions";

const heading = "text-[1.0667rem] font-semibold text-sd-title";
const muted = "text-[0.8667rem] text-sd-muted";

/** The request's tasks: what is being done, by whom and when. No descriptions, costs or estimates. */
export async function PortalTasksTab({ requestId }: { requestId: string }) {
  const tasks = await requesterTasks(requestId);
  return (
    <section className="space-y-2">
      <h2 className={heading}>Tasks</h2>
      <Table head={["Task", "Status", "Owner", "Scheduled start", "Scheduled end", "Done"]} empty="No tasks on this request.">
        {tasks.map((t) => (
          <tr key={t.id}>
            <Td>{t.title}</Td>
            <Td>{TASK_STATUS_LABEL[t.status]}</Td>
            <Td>{t.owner?.name ?? "—"}</Td>
            <Td>{t.scheduledStart ? formatDateTime(t.scheduledStart) : "—"}</Td>
            <Td>{t.scheduledEnd ? formatDateTime(t.scheduledEnd) : "—"}</Td>
            <Td>{t.percentComplete === null ? "—" : `${t.percentComplete}%`}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

/** The request's checklists and how far along they are, read-only. */
export async function PortalChecklistsTab({ requestId }: { requestId: string }) {
  const checklists = await db.requestChecklist.findMany({ where: { requestId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, items: true } });
  return (
    <section className="space-y-3">
      <h2 className={heading}>Checklists</h2>
      {checklists.length === 0 ? <p className={muted}>No checklists on this request.</p> : null}
      {checklists.map((c) => {
        const items = parseItems(c.items);
        return (
          <div key={c.id} className="rounded border border-sd-border p-3">
            <h3 className="text-[0.9333rem] font-semibold text-sd-text">
              {c.name} <span className="font-normal text-sd-muted">({items.filter((i) => i.done).length}/{items.length})</span>
            </h3>
            <ul className="mt-2 space-y-1 text-[0.8667rem]">
              {items.map((item, i) => (
                <li key={i} data-checklist-item={item.text} className="flex items-start gap-2">
                  <input type="checkbox" checked={item.done} readOnly disabled aria-label={item.text} className="mt-0.5 h-4 w-4 accent-indigo-600" />
                  <span className={item.done ? "text-sd-muted line-through" : "text-sd-text"}>
                    {item.text}
                    {item.value ? <span className="text-sd-muted"> ({item.value})</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/**
 * The requester's own reminders on the request and a form to add one. Shared by the Reminders
 * tab and the actions menu, with `idPrefix` keeping their fields apart when both are on the page.
 */
export function PortalReminders({
  requestId,
  reminders,
  idPrefix,
}: {
  requestId: string;
  reminders: { id: string; note: string; remindAt: Date }[];
  idPrefix: string;
}) {
  const id = (name: string) => `${idPrefix}-reminder-${name}`;
  return (
    <>
      <ActionForm action={portalReminder.bind(null, requestId)} submitLabel="Remind me" className="space-y-2">
        <Field label="Summary" name="note" id={id("note")}>
          <Input id={id("note")} name="note" defaultValue="Check on this request" maxLength={500} />
          <FieldError name="note" />
        </Field>
        <Field label="Date" name="remindAt" id={id("at")}>
          <Input id={id("at")} name="remindAt" type="datetime-local" />
          <FieldError name="remindAt" />
        </Field>
        <Field label="Email me before" name="emailBefore" id={id("email")}>
          <Select id={id("email")} name="emailBefore" options={EMAIL_BEFORE.map((o) => ({ value: o.value, label: o.label }))} defaultValue="" />
          <FieldError name="emailBefore" />
        </Field>
      </ActionForm>
      {reminders.length ? (
        <ul className="mt-3 space-y-1 border-t border-sd-border pt-2 text-[0.8667rem] text-sd-text">
          {reminders.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2">
              <span className="min-w-0">
                {r.note} <span className="text-[0.8rem] text-sd-muted">{formatDateTime(r.remindAt)}</span>
              </span>
              <ConfirmButton action={deleteReminderAction.bind(null, r.id)} label="Remove" variant="ghost" />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** Announcements made from the request that the requester may read, running now. */
export async function PortalAnnouncementsTab({ requestId, reader }: { requestId: string; reader: { id: string; userType: string } }) {
  const rows = await requesterAnnouncements(requestId, reader);
  return (
    <section className="space-y-2">
      <h2 className={heading}>Announcements</h2>
      <Table head={["Title", "Type", "From", "Until"]} empty="No announcements about this request.">
        {rows.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/portal/announcements/${a.id}`} className="font-medium text-indigo-700 hover:underline">
                {a.title}
              </Link>
            </Td>
            <Td>{a.type ? <Badge color={a.type.color}>{a.type.name}</Badge> : "—"}</Td>
            <Td>{formatDateTime(a.startsAt)}</Td>
            <Td>{a.endsAt ? formatDateTime(a.endsAt) : "—"}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}

/** The request's history as the requester sees it (see portal-history.ts). */
export async function PortalHistoryTab({
  requestId,
  viewerId,
  properties,
  showApprovals,
}: {
  requestId: string;
  viewerId: string;
  properties: readonly PortalProperty[];
  showApprovals: boolean;
}) {
  const items = await requesterHistoryOf(requestId, { viewerId, properties, showApprovals });
  // Phase 276: only a whole date and time is shown as one (a subject can begin like a date).
  const show = (v: string | null) => {
    if (v === null) return "empty";
    const at = historyDate(v);
    return at ? formatDateTime(at) : v;
  };
  return (
    <section className="space-y-2">
      <h2 className={heading}>History</h2>
      {items.length === 0 ? <p className={muted}>Nothing yet.</p> : null}
      <ol className="space-y-2">
        {items.map((e) => (
          <li key={e.id} data-history={e.what} className="rounded border border-sd-border px-3 py-2 text-[0.8667rem]">
            <div className="flex flex-wrap gap-2 text-[0.8rem] text-sd-muted">
              <span className="font-medium text-sd-text">{e.who}</span>
              <span>{e.what}</span>
              <span>· {formatDateTime(e.at)}</span>
            </div>
            {e.changes.length ? (
              <ul className="mt-1 space-y-0.5">
                {e.changes.map((c, i) => (
                  <li key={i}>
                    <span className="text-sd-muted">{c.label}:</span> <span className="line-through decoration-slate-300">{show(c.from)}</span> → <span>{show(c.to)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Phase 399: the Escalation tab. The requester escalates their own open request here with a
 * reason (and sees who it goes to, by name), and reads each escalation and how it ended.
 */
export async function PortalEscalationTab({
  requestId,
  viewerId,
  canEscalate,
  goesTo,
  blocked,
}: {
  requestId: string;
  viewerId: string;
  canEscalate: boolean;
  /** Who an escalation would go to now, in words (only while it can be escalated). */
  goesTo: string | null;
  /** Why it cannot be escalated now, when it cannot and nothing is open. */
  blocked: string | null;
}) {
  const entries = await db.auditLog.findMany({
    where: { entityType: "Request", entityId: requestId, action: { in: ["request.escalated", "request.escalation_handled"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { action: true, actorType: true, actorId: true, actor: { select: { name: true } }, createdAt: true, changes: true },
  });
  const records = escalationRecords(entries, viewerId);
  return (
    <section className="max-w-3xl space-y-4" data-escalation-tab>
      <h2 className={heading}>Escalation</h2>
      {canEscalate ? (
        <Card id="escalate" className="space-y-3 p-4">
          <p className="text-[0.8667rem] text-sd-text">
            Not happy with how this request is going? Escalate it and tell us why. {goesTo ? <>It goes to {goesTo}.</> : null}
          </p>
          <ActionForm action={portalEscalate.bind(null, requestId)} submitLabel="Escalate request" className="space-y-3">
            <Field label="Why are you escalating it?" name="reason" id="escalate-reason">
              <Textarea id="escalate-reason" name="reason" rows={4} maxLength={ESCALATION_REASON_MAX} required />
              <FieldError name="reason" />
            </Field>
          </ActionForm>
        </Card>
      ) : blocked ? (
        <p className={muted}>{blocked}</p>
      ) : null}
      {records.length ? (
        <ol className="space-y-3">
          {records.map((r) => (
            <li
              key={r.raisedAt.toISOString()}
              data-escalation={r.handledAt ? "handled" : "open"}
              className={r.handledAt ? "rounded border border-sd-border px-4 py-3 text-[0.8667rem]" : "rounded bg-amber-50 px-4 py-3 text-[0.8667rem] text-amber-900"}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge color={r.handledAt ? "#16a34a" : "#d97706"}>{r.handledAt ? "Handled" : "Open"}</Badge>
                <span className="font-medium">
                  Escalated by {r.raisedBy} on {formatDateTime(r.raisedAt)}
                </span>
              </div>
              <p className="mt-1 whitespace-pre-wrap">Reason: {r.reason}</p>
              {r.to ? <p className="mt-1">Sent to {r.to}.</p> : null}
              {r.handledAt ? (
                <p className="mt-1 text-sd-muted">
                  Handled by {r.handledBy} on {formatDateTime(r.handledAt)}
                  {r.note ? `: ${r.note}` : "."}
                </p>
              ) : (
                <p className="mt-1">The service desk will get back to you. You can escalate it again once this escalation is handled.</p>
              )}
            </li>
          ))}
        </ol>
      ) : canEscalate || blocked ? null : (
        <p className={muted}>This request has not been escalated.</p>
      )}
    </section>
  );
}
