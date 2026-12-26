import { ArrowDownWideNarrow, ArrowUpNarrowWide, BellRing, Mail, Reply, StickyNote } from "lucide-react";
import { requestAutoNotifications } from "@/lib/requests/auto-notifications-data";
import type { ReactNode } from "react";
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { LazyDetails } from "@/components/lazy-details";
import { FormAttachments, type FormFile } from "@/components/form-attachments";
import { noteRights } from "@/lib/requests/note-edits";
import { editorHtml } from "@/lib/rich-text/text";
import { showPictures } from "@/lib/rich-text/pictures";
import { ConversationDay, ConversationTimeline, TimelineEntry } from "@/components/screens";
import { TemplatePicker } from "@/components/template-picker";
import { Card, Field, Input, rowIconLink } from "@/components/ui";
import type { FilledTemplate } from "@/lib/requests/response-templates";
import { db } from "@/lib/db";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { byDay } from "@/lib/requests/conversation-days";
import { CONVERSATION_ORDERS, inConversationOrder, otherConversationOrder, type ConversationOrder } from "@/lib/requests/conversation-order";
import { deleteNoteAction, editNoteAction, postComment, setConversationOrderAction } from "../actions";
import type { RequestDetail } from "../detail-data";
import { ComposerKind, ConversationFilter } from "./composer-kind";
import { markMentionsHtml, MENTION, mentionCandidates } from "@/lib/requests/mentions";
import { FileDrop } from "@/components/file-drop";
import { RichText } from "@/components/rich-text";
import { RichTextEditor } from "@/components/rich-text-editor";
import { VoiceTyping } from "@/components/voice-typing";
import { greetingFor } from "@/lib/voice-typing";

type CommentKind = "REPLY" | "REQUESTER_MESSAGE" | "NOTE";

const KIND_LABEL: Record<CommentKind, string> = { REPLY: "Reply", REQUESTER_MESSAGE: "From requester", NOTE: "Note" };

export async function ConversationsTab({
  request,
  canReply,
  notePublicByDefault,
  noteEmailTechnician,
  voiceTyping = false,
  timeZone,
  templates = [],
  compose = null,
  hide = [],
  show = [],
  order = "oldest",
  viewerId,
  canDeleteRequest = false,
}: {
  request: RequestDetail;
  /** The person may edit the request (and so reply, and edit or delete their own notes). */
  canReply: boolean;
  /** Phase 318: the person may delete the request, and so any of its notes. */
  canDeleteRequest?: boolean;
  notePublicByDefault: boolean;
  noteEmailTechnician?: boolean;
  /** Phase 445: the Speak button is offered (Request settings). */
  voiceTyping?: boolean;
  timeZone?: string;
  templates?: FilledTemplate[];
  /** ?compose=: the composer opens only when asked for, as a reply or a note. */
  compose?: "reply" | "note" | null;
  /** ?hide=: the kinds of message left out ("emails", "notes"). */
  hide?: string[];
  /** Phase 239: ?show=: the kinds left out until asked for ("auto": Auto notifications). */
  show?: string[];
  /** Phase 240: the person's order for conversations (oldest first unless they chose newest). */
  order?: ConversationOrder;
  /** The person looking: left out of the @ suggestions. */
  viewerId: string;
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
  // Phase 239: the mails the request's notification rules sent, when asked for, among the messages by date.
  const autos = show.includes("auto") ? await requestAutoNotifications(request.id) : [];
  // Phase 240: in the person's order; the description opens the conversation, so it comes last newest first.
  const timeline = inConversationOrder(
    [...comments.map((c) => ({ at: c.createdAt, comment: c, auto: null })), ...autos.map((a) => ({ at: a.at, comment: null, auto: a }))],
    order,
  );
  const newest = order === "newest";
  const next = otherConversationOrder(order);
  // Names of the people the notes really mention, so only those are shown as mentions.
  const mentionIds = [...new Set(comments.flatMap((c) => c.mentionIds))];
  const [mentionedNames, candidates] = await Promise.all([
    mentionIds.length ? db.user.findMany({ where: { id: { in: mentionIds } }, select: { id: true, name: true } }) : [],
    compose === "note" ? mentionCandidates(request.id, viewerId) : [],
  ]);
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

  const description = (
    <TimelineEntry
      icon={<Mail className="h-3.5 w-3.5" aria-hidden />}
      label="Description"
      foldable
      header={
        <>
          <span className="font-semibold text-sd-title">{request.requester.name}</span>
          <span>-</span>
          <span>{formatDateTime(request.createdAt, timeZone)}</span>
        </>
      }
      footer={footer}
    >
      {/* Only the sanitized formatting is rendered as HTML (src/components/rich-text.tsx). */}
      {request.description ? <RichText html={request.descriptionHtml} text={request.description} /> : <span className="text-slate-400">No description.</span>}
    </TimelineEntry>
  );

  const entry = ({ comment: c, auto }: (typeof timeline)[number]) =>
    auto ? (
      <TimelineEntry
        key={`auto-${auto.id}`}
        icon={<BellRing className="h-3.5 w-3.5" aria-hidden />}
        label="Auto notification"
        mine
        foldable
        header={
          <>
            <span className="font-semibold text-sd-title">{auto.label}</span>
            <span>-</span>
            <span>{formatDateTime(auto.at, timeZone)}</span>
            <span>· to {auto.to.join(", ")}</span>
          </>
        }
      >
        <span className="block font-semibold">{auto.subject}</span>
        {auto.body}
      </TimelineEntry>
    ) : c ? (
      <TimelineEntry
        key={c.id}
        icon={c.kind === "NOTE" ? <StickyNote className="h-3.5 w-3.5" aria-hidden /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
        label={KIND_LABEL[c.kind]}
        note={c.kind === "NOTE"}
        // The desk's replies and notes sit on the right; the requester's messages on the left.
        mine={c.kind !== "REQUESTER_MESSAGE"}
        foldable
        header={
          <>
            <span className="font-semibold text-sd-title">{c.author?.name ?? c.authorEmail ?? "Unknown"}</span>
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
                    <a href={`/attachments/${a.id}`} className="inline-flex items-center rounded-full bg-white px-2.5 py-1 font-semibold text-indigo-700 shadow-card hover:underline">
                      {a.fileName}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
            {c.kind === "NOTE" ? <NoteActions note={c} rights={noteRights(c, viewerId, { editRequest: canReply, deleteRequest: canDeleteRequest })} /> : null}
            {footer}
          </>
        }
      >
        {c.bodyHtml ? (
          <RichText html={c.bodyHtml} pictures decorate={c.kind === "NOTE" ? (h) => markMentionsHtml(h, new Set(mentionedNames.filter((u) => c.mentionIds.includes(u.id)).map((u) => u.name))) : undefined} />
        ) : c.kind === "NOTE" ? (
          <MentionText text={c.body} names={new Set(mentionedNames.filter((u) => c.mentionIds.includes(u.id)).map((u) => u.name))} />
        ) : (
          c.body
        )}
      </TimelineEntry>
    ) : null;

  // Phase 241: the messages under a pill for their day, in the reader's zone; the description keeps its own pill.
  const days = byDay(timeline, timeZone ?? viewerTimeZone(), new Date()).map((d) => (
    <ConversationDay key={d.key} day={d.key} label={d.label}>
      {d.items.map(entry)}
    </ConversationDay>
  ));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[1.0625rem] font-extrabold text-sd-title">Conversations</h2>
        <div className="flex flex-wrap items-center gap-3">
          <ConversationFilter key={`${[...hidden].sort().join(",")}|${[...show].sort().join(",")}`} action={base} hide={[...hidden]} show={show} keep={compose ? { compose } : undefined} />
          {/* Phase 240: the reference's sort toggle, kept for the person on every request. */}
          <form action={setConversationOrderAction.bind(null, request.number, next)} data-conversation-order={order}>
            <button type="submit" title={`Show ${CONVERSATION_ORDERS[next].toLowerCase()}`} className={rowIconLink}>
              {newest ? <ArrowDownWideNarrow className="h-4 w-4" aria-hidden /> : <ArrowUpNarrowWide className="h-4 w-4" aria-hidden />}
              <span className="sr-only">Show {CONVERSATION_ORDERS[next].toLowerCase()}</span>
            </button>
          </form>
        </div>
      </div>

      {compose ? (
        <Card id="composer" className="p-5 ring-2 ring-indigo-100">
          <ActionForm action={postComment.bind(null, request.id)} submitLabel="Send" className="space-y-3">
            <ComposerKind canReply={canReply} notePublicByDefault={notePublicByDefault} noteEmailTechnician={noteEmailTechnician} initial={compose === "note" ? "NOTE" : "REPLY"} />
            <TemplatePicker target="body" templates={templates} label="Insert reply template" />
            {voiceTyping ? <VoiceTyping target="body" greeting={greetingFor(request.requester.name)} /> : null}
            <Field label="Message" name="body" hint="In a note, type @ to mention a technician.">
              <RichTextEditor name="body" rows={5} mentionPeople={candidates} mentionWhenKind="NOTE" pictures />
              <FieldError name="body" />
            </Field>
            <Field label="Attachments" name="files">
              <FileDrop id="files" />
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

      <ConversationTimeline before={newest && days.length ? days : undefined} after={!newest && days.length ? days : undefined}>
        {description}
      </ConversationTimeline>
    </div>
  );
}

/**
 * Phase 318: the reference's Edit and Delete beside a note, for those who may (see noteRights). Edit
 * opens the note's text in the editor; Delete asks first and takes the note's files with it.
 */
function NoteActions({ note, rights }: { note: { id: string; body: string; bodyHtml: string | null; isPublic: boolean; attachments: FormFile[] }; rights: { edit: boolean; delete: boolean } }) {
  if (!rights.edit && !rights.delete) return null;
  return (
    <div className="mt-2 flex flex-wrap items-start gap-3 text-[0.8125rem]" data-note-actions>
      {rights.edit ? (
        <LazyDetails name={`edit-note-${note.id}`} summary="Edit note" openSummary="Close" summaryClassName="text-indigo-700 hover:underline" className="w-full max-w-2xl">
          <ActionForm action={editNoteAction.bind(null, note.id)} submitLabel="Save note" className="mt-2 space-y-2">
            <Field label="Note" name="body" id={`note-${note.id}-body`}>
              <RichTextEditor name="body" id={`note-${note.id}-body`} rows={4} initialHtml={showPictures(editorHtml(note.body, note.bodyHtml), { editable: true })} pictures />
              <FieldError name="body" />
            </Field>
            {/* Phase 321: the note's visibility and its files, as on the Add form. */}
            <label className="flex items-center gap-2 text-[0.8125rem] text-sd-text">
              <input type="checkbox" name="isPublic" defaultChecked={note.isPublic} className="h-4 w-4 accent-indigo-600" />
              Visible to the requester
            </label>
            <FormAttachments idPrefix={`note-${note.id}-`} existing={note.attachments} />
          </ActionForm>
        </LazyDetails>
      ) : null}
      {rights.delete ? (
        <ConfirmButton
          action={deleteNoteAction.bind(null, note.id)}
          label="Delete note"
          variant="ghost"
          confirm={note.attachments.length ? "Delete this note and its files?" : "Delete this note?"}
        />
      ) : null}
    </div>
  );
}

/** A note's text with its real mentions marked; any other @[Name] reads as plain @Name. */
function MentionText({ text, names }: { text: string; names: Set<string> }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    parts.push(text.slice(last, m.index));
    const name = m[1].trim();
    parts.push(
      names.has(name) ? (
        <span key={m.index} data-mention className="rounded bg-indigo-50 px-0.5 font-medium text-indigo-700">
          @{name}
        </span>
      ) : (
        `@${name}`
      ),
    );
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
