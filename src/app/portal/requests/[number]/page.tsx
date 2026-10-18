import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CustomFieldValues } from "@/components/custom-field-inputs";
import { AnswerList } from "@/components/question-fields";
import { Badge, Card, Field, Input, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadPortalProfile, mayEditOwn, peopleInScope, portalStatus, portalVisibleWhere, PUBLIC_COMMENTS } from "@/lib/portal";
import { myReminders } from "@/lib/reminders";
import { deleteReminderAction } from "@/app/(console)/reminders/actions";
import { parseValues } from "@/lib/requests/custom-fields";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { portalCloseOrCancel, portalEdit, portalReminder, portalReply } from "../../actions";

export default async function PortalRequestPage({ params, searchParams }: PageProps<"/portal/requests/[number]">) {
  const user = await requireUser();
  const number = Number((await params).number);
  const created = (await searchParams).created === "1";
  if (!Number.isInteger(number)) notFound();
  const request = await db.request.findFirst({
    where: { AND: [await portalVisibleWhere(user.id), { number }] },
    include: {
      status: true,
      technician: { select: { name: true } },
      template: { select: { name: true } },
      attachments: { where: { commentId: null } },
      comments: {
        where: PUBLIC_COMMENTS,
        orderBy: { createdAt: "asc" },
        include: { author: { select: { name: true } }, attachments: true },
      },
      approvalStages: { orderBy: { stage: "asc" }, include: { approvals: { include: { approver: { select: { name: true } } } } } },
    },
  });
  if (!request) notFound();
  const [settings, portal, portalFields, profile] = await Promise.all([
    getSetting("requests"),
    getSetting("portal"),
    // Requesters only see the additional fields shown in the portal.
    db.customField.findMany({ where: { showInPortal: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }),
    loadPortalProfile(user.id),
  ]);
  const ref = formatRef(request, settings);
  const completed = request.status.statusType === "COMPLETED";
  // A department colleague's request is read-only: replying, closing and cancelling stay with
  // the person it is for and whoever raised it (the server actions check the same).
  const mine = request.requesterId === user.id || request.createdById === user.id;
  const canEditOwn = mine && !completed && mayEditOwn(portal.editOwn, request.kind);
  const recipientScope = mine && portal.allowRecipients ? peopleInScope(profile, portal.recipientScope) : null;
  const [recipients, reminders] = await Promise.all([
    recipientScope ? db.user.findMany({ where: recipientScope, orderBy: { name: "asc" }, select: { id: true, name: true, email: true }, take: 300 }) : [],
    mine && portal.requesterReminders ? myReminders(user.id, { requestId: request.id, take: 20 }) : [],
  ]);

  return (
    <div className="space-y-5">
      <Link href="/portal/requests" className="text-sm text-indigo-700 hover:underline">
        ← My requests
      </Link>
      {created ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          Thanks, your request {ref} has been received. We have emailed you a confirmation.
        </p>
      ) : null}
      <div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <span>{ref}</span>
          <Badge color={request.status.color}>{portalStatus(request.status)}</Badge>
          {request.approvalStatus === "PENDING" ? <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Waiting for approval</span> : null}
        </div>
        <h1 className="mt-1 text-xl font-semibold">{request.subject}</h1>
        <p className="text-sm text-slate-500">
          Raised {formatDateTime(request.createdAt)}
          {request.template ? ` · ${request.template.name}` : ""}
          {request.technician ? ` · handled by ${request.technician.name}` : ""}
        </p>
        {!mine ? <p className="mt-1 text-xs text-slate-500">You can read this request because it was raised in your department.</p> : null}
      </div>

      {canEditOwn ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-indigo-700">Edit this request</summary>
          <ActionForm action={portalEdit.bind(null, request.id)} submitLabel="Save" className="mt-2 max-w-2xl space-y-2">
            <Field label="Subject" name="subject" id="edit-subject">
              <Input id="edit-subject" name="subject" defaultValue={request.subject} maxLength={250} />
              <FieldError name="subject" />
            </Field>
            <Field label="Description" name="description" id="edit-description">
              <Textarea id="edit-description" name="description" rows={4} defaultValue={request.description ?? ""} />
            </Field>
          </ActionForm>
        </details>
      ) : null}
      {mine && portal.requesterReminders ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-indigo-700">Remind me{reminders.length ? ` · ${reminders.length}` : ""}</summary>
          <div className="mt-2 max-w-lg space-y-2">
            <ActionForm action={portalReminder.bind(null, request.id)} submitLabel="Remind me" className="space-y-2">
              <Field label="Remind me about" name="note" id="portal-reminder-note">
                <Input id="portal-reminder-note" name="note" defaultValue="Check on this request" maxLength={500} />
                <FieldError name="note" />
              </Field>
              <Field label="When" name="remindAt" id="portal-reminder-at">
                <Input id="portal-reminder-at" name="remindAt" type="datetime-local" />
                <FieldError name="remindAt" />
              </Field>
            </ActionForm>
            {reminders.length ? (
              <ul className="space-y-1">
                {reminders.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span>
                      {r.note} <span className="text-xs text-slate-500">{formatDateTime(r.remindAt)}</span>
                    </span>
                    <ConfirmButton action={deleteReminderAction.bind(null, r.id)} label="Remove" variant="ghost" />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </details>
      ) : null}

      {mine && request.status.systemKey === "resolved" && portal.allowClose ? (
        <Card className="border-green-200 bg-green-50 p-4">
          <p className="text-sm font-medium">We think this is fixed.</p>
          {request.resolution ? <p className="mt-1 text-sm whitespace-pre-wrap">{request.resolution}</p> : null}
          <div className="mt-3 flex flex-wrap gap-3">
            <ActionForm action={portalCloseOrCancel.bind(null, request.id, "close")} submitLabel="Yes, it is fixed" className="flex flex-col gap-2">
              <span className="sr-only">Confirm the fix</span>
            </ActionForm>
            <p className="self-center text-sm text-slate-600">Still a problem? Reply below and we will reopen it.</p>
          </div>
        </Card>
      ) : completed && request.resolution ? (
        <Card className="p-4">
          <h2 className="text-sm font-semibold">Resolution</h2>
          <p className="mt-1 text-sm whitespace-pre-wrap">{request.resolution}</p>
        </Card>
      ) : null}

      <Card className="p-4">
        <h2 className="mb-2 text-sm font-semibold">Description</h2>
        <p className="text-sm whitespace-pre-wrap">{request.description || <span className="text-slate-400">No description.</span>}</p>
        {Array.isArray(request.answers) && request.answers.length ? (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <AnswerList answers={request.answers} />
          </div>
        ) : null}
        {portalFields.some((d) => parseValues(request.customFields)[d.key] !== undefined) ? (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <CustomFieldValues defs={portalFields} values={parseValues(request.customFields)} />
          </div>
        ) : null}
        {request.attachments.length ? (
          <ul className="mt-3 flex flex-wrap gap-2 text-xs">
            {request.attachments.map((a) => (
              <li key={a.id}>
                <a href={`/attachments/${a.id}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-indigo-700 hover:underline">
                  {a.fileName}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      {mine && portal.showApprovals && request.approvalStages.length ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Approvals</h2>
          <ol className="space-y-1 text-sm">
            {request.approvalStages.map((s) => (
              <li key={s.id}>
                Stage {s.stage}: {s.status === "PENDING" ? (s.isActive ? "waiting" : "not started") : s.status.toLowerCase()}
                <span className="text-slate-500"> · {s.approvals.map((a) => `${a.approver.name} (${a.status.toLowerCase()})`).join(", ")}</span>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Conversation</h2>
        {request.comments.length === 0 ? <p className="text-sm text-slate-500">No messages yet.</p> : null}
        {request.comments.map((c) => {
          const mine = c.kind === "REQUESTER_MESSAGE";
          return (
            <div key={c.id} className={`rounded-lg border p-4 ${mine ? "border-sky-200 bg-sky-50/50" : "border-slate-200 bg-white"}`}>
              <div className="mb-1 text-xs text-slate-500">
                <span className="font-medium text-slate-700">{mine ? "You" : (c.author?.name ?? "Service desk")}</span> · {formatDateTime(c.createdAt)}
              </div>
              <div className="text-sm whitespace-pre-wrap">{c.body}</div>
              {c.attachments.length ? (
                <ul className="mt-2 flex flex-wrap gap-2 text-xs">
                  {c.attachments.map((a) => (
                    <li key={a.id}>
                      <a href={`/attachments/${a.id}`} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-indigo-700 hover:underline">
                        {a.fileName}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          );
        })}
        {mine && request.status.systemKey !== "canceled" ? (
          <Card className="p-4">
            <ActionForm action={portalReply.bind(null, request.id)} submitLabel="Send message" className="space-y-3">
              <Field label={completed ? "Reply (this reopens the request if it was closed recently)" : "Add a message"} name="body">
                <Textarea name="body" rows={4} />
                <FieldError name="body" />
              </Field>
              <Field label="Attachments" name="files">
                <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
                <FieldError name="files" />
              </Field>
              {recipients.length ? (
                <Field label="Also keep informed" name="recipients" id="portal-recipients" hint="They get the updates on this request by email. Hold Ctrl to pick several.">
                  <select id="portal-recipients" name="recipients" multiple className="mt-1 block h-28 w-full rounded-md border border-slate-300 px-2 py-1 text-sm">
                    {recipients
                      .filter((p) => !request.emailsToNotify.includes(p.email))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                  <FieldError name="recipients" />
                </Field>
              ) : null}
            </ActionForm>
          </Card>
        ) : null}
      </section>

      {mine && !completed && portal.allowCancel ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-600">{portal.cancelMode === "request" ? "Ask to cancel this request" : "Cancel this request"}</summary>
          <ActionForm
            action={portalCloseOrCancel.bind(null, request.id, "cancel")}
            submitLabel={portal.cancelMode === "request" ? "Ask to cancel" : "Cancel request"}
            className="mt-2 max-w-lg space-y-2"
          >
            <Field label="Reason (optional)" name="note">
              <Textarea name="note" rows={2} />
            </Field>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}
