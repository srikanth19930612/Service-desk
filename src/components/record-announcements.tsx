// The Announcements tab of a problem, change or release: what was announced about it, and a
// form that starts from the record's title and description.
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Checkbox, Field, Input, Select, Table, Td } from "@/components/ui";
import { addRecordAnnouncementAction, deleteRecordAnnouncementAction } from "@/app/(console)/record-announcement-actions";
import { db } from "@/lib/db";
import { toLocalInput } from "@/lib/local-time";
import { recordAnnouncements, type RecordKind } from "@/lib/record-announcements";
import { AnnouncementAccessFields } from "@/components/announcement-access-fields";
import { shareOptions } from "@/lib/announcement-form";
import { ACCESS_LABEL, type AnnouncementReader } from "@/lib/announcements";
import { formatDateTime } from "@/lib/time";
import { RichTextEditor } from "@/components/rich-text-editor";
import { editorHtml } from "@/lib/rich-text/text";

export async function RecordAnnouncements({
  kind,
  recordId,
  canEdit,
  defaults,
  viewer,
}: {
  kind: RecordKind;
  recordId: string;
  canEdit: boolean;
  /** The form's starting text: the record's title and description (with its formatting, when it has one). */
  defaults: { title: string; body: string | null; bodyHtml?: string | null };
  viewer: AnnouncementReader;
}) {
  const [rows, types, priorities, groups] = await Promise.all([
    recordAnnouncements(kind, recordId, viewer),
    canEdit ? db.announcementType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    canEdit ? db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    canEdit ? shareOptions() : { technicianGroups: [], userGroups: [] },
  ]);
  const idp = `${kind}-announcement`;
  return (
    <div className="space-y-4">
      <Table head={["Announcement", "Access level", "Comments", "Shown", "By", ""]} empty={`No announcements about this ${kind} yet.`}>
        {rows.map((a) => (
          <tr key={a.id}>
            <Td>
              <Link href={`/announcements/${a.id}`} className="text-indigo-700 hover:underline">
                {a.title}
              </Link>
              {a.type ? (
                <span className="ml-2">
                  <Badge color={a.type.color}>{a.type.name}</Badge>
                </span>
              ) : null}
            </Td>
            <Td className="whitespace-nowrap">{ACCESS_LABEL[a.access]}</Td>
            <Td>{a._count.comments}</Td>
            <Td className="whitespace-nowrap">
              {formatDateTime(a.startsAt)}
              {a.endsAt ? ` – ${formatDateTime(a.endsAt)}` : ""}
            </Td>
            <Td>{a.createdBy?.name ?? "—"}</Td>
            <Td className="text-right">{canEdit ? <ConfirmButton action={deleteRecordAnnouncementAction.bind(null, kind, recordId, a.id)} label="Delete" variant="ghost" confirm="Delete this announcement?" /> : null}</Td>
          </tr>
        ))}
      </Table>
      {canEdit ? (
        // Phase 197: the record's Actions > Make an announcement comes here.
        <Card id="new-announcement" className="scroll-mt-4 p-4">
          <h2 className="mb-3 text-[0.8667rem] font-semibold text-sd-title">New announcement</h2>
          <ActionForm action={addRecordAnnouncementAction.bind(null, kind, recordId)} submitLabel="Add announcement" className="space-y-3">
            <Field label="Title" name="title" id={`${idp}-title`}>
              <Input name="title" id={`${idp}-title`} defaultValue={defaults.title.slice(0, 200)} maxLength={200} />
              <FieldError name="title" />
            </Field>
            <Field label="Message" name="body" id={`${idp}-body`}>
              <RichTextEditor name="body" id={`${idp}-body`} rows={5} initialHtml={editorHtml((defaults.body ?? "").slice(0, 10_000), defaults.bodyHtml)} />
              <FieldError name="body" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Show from" name="startsAt" id={`${idp}-start`}>
                <Input name="startsAt" id={`${idp}-start`} type="datetime-local" defaultValue={toLocalInput(new Date())} />
                <FieldError name="startsAt" />
              </Field>
              <Field label="Show until (optional)" name="endsAt" id={`${idp}-end`}>
                <Input name="endsAt" id={`${idp}-end`} type="datetime-local" />
                <FieldError name="endsAt" />
              </Field>
              <Field label="Type" name="typeId" id={`${idp}-type`}>
                <Select name="typeId" id={`${idp}-type`} options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— None —" />
              </Field>
              <Field label="Priority" name="priorityId" id={`${idp}-priority`}>
                <Select name="priorityId" id={`${idp}-priority`} options={priorities.map((p) => ({ value: p.id, label: p.name }))} placeholder="— None —" />
              </Field>
            </div>
            <AnnouncementAccessFields idPrefix={idp} options={groups} />
            <Checkbox name="isBanner" label="Show as a banner across the top of every page while it runs" />
            <Field label="Email to" name="emailTo" id={`${idp}-email`} hint="Addresses that get the announcement by email now, separated by commas.">
              <Input name="emailTo" id={`${idp}-email`} />
              <FieldError name="emailTo" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
