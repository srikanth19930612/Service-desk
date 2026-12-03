// Phase 200: a change's or release's Conversations tab, as the reference has it ("Change / Release
// Notifications and Notes"): the shared timeline and filters, Add note, and Send notification with
// To from the record's roles, the people related to it and typed addresses, Cc and Bcc, and the
// subject and message filled in as the reference fills them.
import { ActionForm, FieldError } from "@/components/action-form";
import { ConversationsTab } from "@/components/conversations-tab";
import { Checkbox, Field, Input, Textarea } from "@/components/ui";
import { notifyRecordAction } from "@/app/(console)/work-actions";
import { recordConversations, type ConversationFilter } from "@/lib/record-conversations";
import { NOTIFICATION_TYPE, notifyChoices, SYSTEM_TYPE } from "@/lib/record-notifications";
import { ALL_ROLES, notifyDefaults, NOUN, type NotifyKind } from "@/lib/record-notify";
import { appUrl } from "@/lib/mail/outbox";

const legend = "mb-1.5 text-[0.8rem] font-semibold uppercase tracking-wide text-sd-muted";

export async function RecordConversationsTab({
  kind,
  record,
  userId,
  canEdit,
  filter,
  openForm,
  canDeleteAnyNote = false,
}: {
  /** Phase 322: the person may delete the change or release, and so anyone's note on it. */
  canDeleteAnyNote?: boolean;
  kind: NotifyKind;
  record: { id: string; number: number; title: string; ref: string };
  userId: string;
  canEdit: boolean;
  filter: ConversationFilter;
  openForm: "notify" | "note" | null;
}) {
  const owner = { kind, id: record.id };
  const [entries, choices] = await Promise.all([
    recordConversations({ owner, notification: NOTIFICATION_TYPE[kind], system: SYSTEM_TYPE[kind] }, filter),
    canEdit ? notifyChoices(kind, record.id) : null,
  ]);
  const { lower, title: Noun } = NOUN[kind];
  const defaults = notifyDefaults(kind, record.ref, record.title, `${appUrl()}/${kind}s/${record.number}`);
  return (
    <ConversationsTab
      owner={owner}
      entries={entries}
      userId={userId}
      canEdit={canEdit}
      canDeleteAnyNote={canDeleteAnyNote}
      filter={filter}
      openForm={openForm}
      notifyForm={
        choices ? (
          <ActionForm action={notifyRecordAction.bind(null, kind, record.id)} submitLabel="Send" className="space-y-3">
            <fieldset className="space-y-3" aria-describedby="notify-to-hint">
              <legend className="text-[0.875rem] font-medium text-sd-text">To</legend>
              <p id="notify-to-hint" className="text-[0.8rem] text-sd-muted">
                Everyone in To and Cc sees the others&apos; addresses; use Bcc to keep them private.
              </p>
              <div>
                <p className={legend}>{Noun} roles</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  <Checkbox name="roles" value={ALL_ROLES} label={`All ${lower} roles`} />
                  {choices.roles.map((r) => (
                    <Checkbox
                      key={r.key}
                      name="roles"
                      value={r.key}
                      label={
                        <span>
                          {r.label}
                          <span className="text-sd-muted"> · {r.people.length ? r.people.join(", ") : "nobody"}</span>
                        </span>
                      }
                    />
                  ))}
                </div>
              </div>
              <div>
                <p className={legend}>{Noun} users</p>
                <div className="grid gap-1.5">
                  {choices.groups.map((g) => (
                    <Checkbox key={g.key} name="groups" value={g.key} label={`${g.label} (${g.count})`} />
                  ))}
                </div>
              </div>
              <Field label="Other addresses" name="to" id="notify-to" hint="Anyone else, by email address; separate with commas.">
                <Input id="notify-to" name="to" />
                <FieldError name="to" />
              </Field>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cc" name="cc" id="notify-cc">
                <Input id="notify-cc" name="cc" />
                <FieldError name="cc" />
              </Field>
              <Field label="Bcc" name="bcc" id="notify-bcc">
                <Input id="notify-bcc" name="bcc" />
                <FieldError name="bcc" />
              </Field>
            </div>
            <Field label="Subject" name="subject" id="notify-subject">
              <Input id="notify-subject" name="subject" defaultValue={defaults.subject.slice(0, 250)} />
              <FieldError name="subject" />
            </Field>
            <Field label="Message" name="message" id="notify-message">
              <Textarea id="notify-message" name="message" rows={5} defaultValue={defaults.message} />
              <FieldError name="message" />
            </Field>
          </ActionForm>
        ) : null
      }
    />
  );
}
