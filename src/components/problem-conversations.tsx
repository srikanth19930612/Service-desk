// A problem's Conversations tab, as in the reference: notes, emails sent with "Send
// notification" and system notifications in one timeline, with filters and the two actions.
import { Mail, MessageSquare, Reply, StickyNote } from "lucide-react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { listToolButton } from "@/components/screens";
import { Card, cx, Field, Input, Select, Textarea } from "@/components/ui";
import { addNoteAction, deleteNoteAction } from "@/app/(console)/work-actions";
import { notifyProblemAction } from "@/app/(console)/problems/actions";
import { problemConversations, type ConversationFilter } from "@/lib/problems/conversations";
import type { ConversationOpen } from "@/lib/problems/conversation-open";
import { PROBLEM_AUDIENCES } from "@/lib/problems/notify";
import { formatDateTime } from "@/lib/time";

/**
 * The filter from the address. The form always sends `conv=1`, so a first visit (no marker)
 * gets the reference's defaults, Emails and Notes, while unticking everything stays unticked.
 */
export function readConversationFilter(sp: Record<string, string | string[] | undefined>): ConversationFilter {
  if (sp.conv !== "1") return { emails: true, system: false, notes: true };
  return { emails: sp.emails === "on", system: sp.system === "on", notes: sp.notes === "on" };
}

const KIND = {
  note: { label: "Note", icon: StickyNote, tone: "text-amber-700" },
  email: { label: "Email", icon: Mail, tone: "text-indigo-700" },
  system: { label: "System notification", icon: MessageSquare, tone: "text-slate-500" },
  response: { label: "Response", icon: Reply, tone: "text-emerald-700" },
} as const;

export async function ProblemConversationsTab({
  problem,
  userId,
  canEdit,
  filter,
  open = { form: null, audience: "technicians" },
}: {
  problem: { id: string; number: number; title: string };
  userId: string;
  canEdit: boolean;
  filter: ConversationFilter;
  /** Phase 197: the form to show open, from the problem's Actions (readConversationOpen). */
  open?: ConversationOpen;
}) {
  const entries = await problemConversations(problem.id, filter);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-[0.9333rem] font-semibold text-sd-title">Conversations</h2>
        <form method="get" className="flex flex-wrap items-center gap-3 text-[0.8667rem] text-slate-700" aria-label="Conversation filter">
          <input type="hidden" name="tab" value="conversations" />
          <input type="hidden" name="conv" value="1" />
          <span className="text-sd-muted">Filter:</span>
          {(
            [
              ["emails", "Emails", filter.emails],
              ["system", "System notifications", filter.system],
              ["notes", "Notes", filter.notes],
            ] as const
          ).map(([name, label, on]) => (
            <label key={name} className="flex items-center gap-1.5">
              <input type="checkbox" name={name} defaultChecked={on} className="h-4 w-4 accent-indigo-600" />
              {label}
            </label>
          ))}
          <button type="submit" className={listToolButton}>
            Apply
          </button>
        </form>
      </div>
      {canEdit ? (
        <div className="flex flex-wrap items-start gap-2">
          <details id="send-notification" open={open.form === "notify"} className="group w-full scroll-mt-4 sm:w-auto">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>Send notification</summary>
            <Card className="mt-2 p-4 sm:w-[36rem]">
              <ActionForm action={notifyProblemAction.bind(null, problem.id)} submitLabel="Send" className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="To" name="audience" id="conv-audience">
                    <Select id="conv-audience" name="audience" options={Object.entries(PROBLEM_AUDIENCES).map(([value, label]) => ({ value, label }))} defaultValue={open.audience} />
                  </Field>
                  <Field label="Addresses" name="to" id="conv-to" hint="Only for &quot;These addresses&quot;; separate with commas.">
                    <Input id="conv-to" name="to" />
                    <FieldError name="to" />
                  </Field>
                </div>
                <Field label="Subject" name="subject" id="conv-subject">
                  <Input id="conv-subject" name="subject" defaultValue={`Update on ${problem.title}`.slice(0, 250)} />
                  <FieldError name="subject" />
                </Field>
                <Field label="Message" name="message" id="conv-message">
                  <Textarea id="conv-message" name="message" rows={4} />
                  <FieldError name="message" />
                </Field>
              </ActionForm>
            </Card>
          </details>
          <details id="add-note" open={open.form === "note"} className="w-full scroll-mt-4 sm:w-auto">
            <summary className={cx(listToolButton, "cursor-pointer list-none")}>Add note</summary>
            <Card className="mt-2 p-4 sm:w-[36rem]">
              <ActionForm action={addNoteAction.bind(null, "problem", problem.id)} submitLabel="Save note" className="space-y-3">
                <Field label="Note" name="body" id="conv-note">
                  <Textarea id="conv-note" name="body" rows={3} />
                  <FieldError name="body" />
                </Field>
              </ActionForm>
            </Card>
          </details>
        </div>
      ) : null}
      {entries.length === 0 ? <p className="py-6 text-center text-[0.8667rem] text-sd-muted">No data available.</p> : null}
      <ol className="space-y-3">
        {entries.map((e) => {
          const k = KIND[e.kind];
          const Icon = k.icon;
          return (
            <li key={`${e.kind}-${e.id}`} className="rounded-lg border border-sd-border bg-white p-3 text-[0.8667rem]">
              <div className="mb-1 flex flex-wrap items-center gap-x-2 text-[0.8rem] text-sd-muted">
                <span className={cx("inline-flex items-center gap-1 font-medium", k.tone)}>
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                  {k.label}
                </span>
                {e.kind === "note" ? <span className="font-medium text-sd-text">{e.author ?? "Someone"}</span> : e.kind === "response" ? <span>From {e.from}</span> : <span>To {e.to.join(", ")}</span>}
                <span>{formatDateTime(e.at)}</span>
                {e.kind === "note" && canEdit && e.authorId === userId ? (
                  <span className="ml-auto">
                    <ConfirmButton action={deleteNoteAction.bind(null, "problem", problem.id, e.id)} label="Delete" variant="ghost" confirm="Delete this note?" />
                  </span>
                ) : null}
              </div>
              {e.kind !== "note" ? <p className="font-medium text-sd-text">{e.subject}</p> : null}
              <p className="whitespace-pre-wrap break-words text-sd-text">{e.body}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
