// A problem's Conversations tab, as in the reference: notes, emails sent with "Send
// notification" and system notifications in one timeline, with filters and the two actions.
// Phase 200 moved the tab itself to conversations-tab.tsx; the problem keeps its own form.
import { ActionForm, FieldError } from "@/components/action-form";
import { ConversationsTab } from "@/components/conversations-tab";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { notifyProblemAction } from "@/app/(console)/problems/actions";
import { problemConversations, type ConversationFilter } from "@/lib/problems/conversations";
import type { ConversationOpen } from "@/lib/problems/conversation-open";
import { PROBLEM_AUDIENCES } from "@/lib/problems/notify";

export { readConversationFilter } from "@/components/conversations-tab";

export async function ProblemConversationsTab({
  problem,
  userId,
  canEdit,
  filter,
  open = { form: null, audience: "technicians" },
  canDeleteAnyNote = false,
}: {
  /** Phase 322: the person may delete the problem, and so anyone's note on it. */
  canDeleteAnyNote?: boolean;
  problem: { id: string; number: number; title: string };
  userId: string;
  canEdit: boolean;
  filter: ConversationFilter;
  /** Phase 197: the form to show open, from the problem's Actions (readConversationOpen). */
  open?: ConversationOpen;
}) {
  const entries = await problemConversations(problem.id, filter);
  return (
    <ConversationsTab
      owner={{ kind: "problem", id: problem.id }}
      entries={entries}
      userId={userId}
      canEdit={canEdit}
      canDeleteAnyNote={canDeleteAnyNote}
      filter={filter}
      openForm={open.form}
      notifyForm={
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
      }
    />
  );
}
