import { Mail, Reply, StickyNote } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { TemplatePicker } from "@/components/template-picker";
import { Card, cx, Field, Input, rowIconLink } from "@/components/ui";
import type { FilledTemplate } from "@/lib/requests/response-templates";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { postComment } from "../actions";
import type { RequestDetail } from "../detail-data";
import { ComposerKind, ConversationFilter } from "./composer-kind";

type CommentKind = "REPLY" | "REQUESTER_MESSAGE" | "NOTE";

const KIND_LABEL: Record<CommentKind, string> = { REPLY: "Reply", REQUESTER_MESSAGE: "From requester", NOTE: "Note" };

/** One entry of the timeline: a round icon on the line, then the bubble. */
function Entry({ icon, label, note = false, header, children, footer }: { icon: ReactNode; label: string; note?: boolean; header: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <li className="relative pb-5 pl-7 last:pb-0">
      <span title={label} className="absolute -left-3.5 top-0 flex h-7 w-7 items-center justify-center rounded-full border border-sd-border bg-white text-slate-500">
        {icon}
      </span>
      <div className={cx("rounded-md p-3", note ? "bg-amber-50" : "bg-sd-bubble")}>
        <div className="flex flex-wrap items-center gap-x-1.5 text-[0.8rem] text-sd-muted">
          <span className="sr-only">{label}: </span>
          {header}
        </div>
        <div className="mt-1.5 text-[0.8667rem] whitespace-pre-wrap text-sd-text">{children}</div>
        {footer}
      </div>
    </li>
  );
}

export async function ConversationsTab({
  request,
  canReply,
  notePublicByDefault,
  timeZone,
  templates = [],
  compose = null,
  hide = [],
}: {
  request: RequestDetail;
  canReply: boolean;
  notePublicByDefault: boolean;
  timeZone?: string;
  templates?: FilledTemplate[];
  /** ?compose=: the composer opens only when asked for, as a reply or a note. */
  compose?: "reply" | "note" | null;
  /** ?hide=: the kinds of message left out ("emails", "notes"). */
  hide?: string[];
}) {
  const hidden = new Set(hide);
  const kinds: CommentKind[] = [...(hidden.has("emails") ? [] : (["REPLY", "REQUESTER_MESSAGE"] as const)), ...(hidden.has("notes") ? [] : (["NOTE"] as const))];
  const comments = kinds.length
    ? await db.requestComment.findMany({
        where: { requestId: request.id, kind: { in: kinds } },
        orderBy: { createdAt: "asc" },
        include: { author: { select: { name: true } }, attachments: true },
      })
    : [];
  const base = `/requests/${request.number}`;
  // Icon links under each message. Their names come from hidden text, not aria-label, so they
  // never match a search by label such as "Message" or "Add a note".
  const footer = (
    <div className="-mb-1 mt-2 flex items-center gap-1">
      {canReply ? (
        <Link href={`${base}?compose=reply#composer`} title="Reply to this message" className={rowIconLink}>
          <Reply className="h-4 w-4" aria-hidden />
          <span className="sr-only">Reply to this message</span>
        </Link>
      ) : null}
      <Link href={`${base}?compose=note#composer`} title="Add a note about this message" className={rowIconLink}>
        <StickyNote className="h-4 w-4" aria-hidden />
        <span className="sr-only">Add a note about this message</span>
      </Link>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[1.0667rem] font-semibold text-sd-title">Conversations</h2>
        <ConversationFilter key={[...hidden].sort().join(",")} action={base} hide={[...hidden]} keep={compose ? { compose } : undefined} />
      </div>

      {compose ? (
        <Card id="composer" className="p-4">
          <ActionForm action={postComment.bind(null, request.id)} submitLabel="Send" className="space-y-3">
            <ComposerKind canReply={canReply} notePublicByDefault={notePublicByDefault} initial={compose === "note" ? "NOTE" : "REPLY"} />
            <TemplatePicker target="body" templates={templates} label="Insert reply template" />
            <Field label="Message" name="body">
              <textarea id="body" name="body" rows={5} className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
              <FieldError name="body" />
            </Field>
            <Field label="Attachments" name="files">
              <input id="files" name="files" type="file" multiple className="mt-1 block text-sm" />
              <FieldError name="files" />
            </Field>
            {canReply ? (
              <Field label="CC (replies only)" name="cc">
                <Input name="cc" placeholder="Extra addresses, comma separated" />
                <FieldError name="cc" />
              </Field>
            ) : null}
          </ActionForm>
        </Card>
      ) : null}

      <div>
        <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[0.8rem] text-sd-text">Description</span>
        <ol className="ml-3.5 mt-3 border-l border-sd-border">
          <Entry
            icon={<Mail className="h-3.5 w-3.5" aria-hidden />}
            label="Description"
            header={
              <>
                <span className="font-medium text-indigo-600">{request.requester.name}</span>
                <span>-</span>
                <span>{formatDateTime(request.createdAt, timeZone)}</span>
              </>
            }
            footer={footer}
          >
            {/* Plain text only: request content is never rendered as HTML. */}
            {request.description || <span className="text-slate-400">No description.</span>}
          </Entry>
          {comments.map((c) => (
            <Entry
              key={c.id}
              icon={c.kind === "NOTE" ? <StickyNote className="h-3.5 w-3.5" aria-hidden /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
              label={KIND_LABEL[c.kind]}
              note={c.kind === "NOTE"}
              header={
                <>
                  <span className="font-medium text-indigo-600">{c.author?.name ?? c.authorEmail ?? "Unknown"}</span>
                  <span>-</span>
                  <span>{formatDateTime(c.createdAt, timeZone)}</span>
                  {c.kind === "NOTE" ? <span>{c.isPublic ? "· visible to requester" : "· internal"}</span> : null}
                  {c.emailMessageId ? <span>· by email</span> : null}
                  {c.ccAddresses.length ? <span>· cc {c.ccAddresses.join(", ")}</span> : null}
                </>
              }
              footer={
                <>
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
                  {footer}
                </>
              }
            >
              {c.body}
            </Entry>
          ))}
        </ol>
      </div>
    </div>
  );
}
