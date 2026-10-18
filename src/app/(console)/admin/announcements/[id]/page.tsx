import { appTimeZone } from "@/lib/time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteAnnouncement, saveAnnouncement } from "../actions";

const ZONE = appTimeZone();
const local = (d: Date | null | undefined) => (d ? DateTime.fromJSDate(d, { zone: ZONE }).toFormat("yyyy-LL-dd'T'HH:mm") : "");

export default async function AnnouncementEdit({ params }: PageProps<"/admin/announcements/[id]">) {
  await requireAdmin("admin.portal");
  const { id } = await params;
  const isNew = id === "new";
  const [row, types] = await Promise.all([
    isNew ? null : db.announcement.findUnique({ where: { id } }),
    db.announcementType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  if (!isNew && !row) notFound();

  return (
    <div>
      <Link href="/admin/announcements" className="text-sm text-indigo-700 hover:underline">
        ← Announcements
      </Link>
      <PageHeader
        title={isNew ? "New announcement" : row!.title}
        actions={!isNew ? <ConfirmButton action={deleteAnnouncement.bind(null, id)} label="Delete" variant="danger" confirm="Delete this announcement?" /> : null}
      />
      <ActionForm action={saveAnnouncement.bind(null, isNew ? null : id)}>
        <Field label="Title" name="title">
          <Input name="title" defaultValue={row?.title} />
          <FieldError name="title" />
        </Field>
        <Field label="Type" name="typeId" hint="Kinds of announcement are listed under Announcement types.">
          <Select name="typeId" options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— None —" defaultValue={row?.typeId ?? ""} />
        </Field>
        <Field label="Message" name="body">
          <Textarea name="body" rows={8} defaultValue={row?.body} />
          <FieldError name="body" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Show from" name="startsAt">
            <Input name="startsAt" type="datetime-local" defaultValue={local(row?.startsAt ?? new Date())} />
            <FieldError name="startsAt" />
          </Field>
          <Field label="Show until (optional)" name="endsAt">
            <Input name="endsAt" type="datetime-local" defaultValue={local(row?.endsAt)} />
            <FieldError name="endsAt" />
          </Field>
        </div>
        <Checkbox name="showToRequesters" label="Show to requesters in the portal" defaultChecked={row?.showToRequesters ?? true} />
      </ActionForm>
    </div>
  );
}
