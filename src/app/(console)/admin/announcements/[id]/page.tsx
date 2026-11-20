import { appTimeZone } from "@/lib/time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DateTime } from "luxon";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AnnouncementAccessFields } from "@/components/announcement-access-fields";
import { shareOptions } from "@/lib/announcement-form";
import { oneRequestWhere } from "@/lib/requests/scope";
import { deleteAnnouncement, saveAnnouncement } from "../actions";
import { RichTextEditor } from "@/components/rich-text-editor";
import { editorHtml } from "@/lib/rich-text/text";

const ZONE = appTimeZone();
const local = (d: Date | null | undefined) => (d ? DateTime.fromJSDate(d, { zone: ZONE }).toFormat("yyyy-LL-dd'T'HH:mm") : "");

export default async function AnnouncementEdit({ params, searchParams }: PageProps<"/admin/announcements/[id]">) {
  const user = await requireAdmin("admin.portal");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const [found, types, priorities, templates] = await Promise.all([
    isNew ? null : db.announcement.findUnique({ where: { id }, include: { shares: { select: { technicianGroupId: true, userGroupId: true } } } }),
    db.announcementType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    isNew ? db.announcementTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }) : [],
  ]);
  const groups = await shareOptions(found?.shares.flatMap((s) => (s.technicianGroupId ? [s.technicianGroupId] : [])) ?? []);
  // A new announcement can start from a template's title, message and type.
  const template = isNew && typeof sp.template === "string" ? templates.find((t) => t.id === sp.template) : undefined;
  // ... or from a request ("Make announcement" on its page): its subject and description, read in the admin's own request scope.
  const requestWhere = isNew && typeof sp.fromRequest === "string" ? oneRequestWhere(user, "view", sp.fromRequest) : null;
  const source = requestWhere ? await db.request.findFirst({ where: requestWhere, select: { subject: true, description: true, descriptionHtml: true } }) : null;
  const fromRequest = source
    ? { title: source.subject.slice(0, 200), body: (source.description ?? "").slice(0, 5000), bodyHtml: source.descriptionHtml, typeId: null, startsAt: new Date(), endsAt: null }
    : null;
  const row = found ?? (template ? { title: template.title, body: template.body, bodyHtml: null, typeId: template.typeId, startsAt: new Date(), endsAt: null } : fromRequest);
  if (!isNew && !row) notFound();

  return (
    <div>
      <PageHeader back={{ href: "/admin/announcements", label: "Announcements" }}
        title={isNew ? "New announcement" : found!.title}
        actions={!isNew ? <ConfirmButton action={deleteAnnouncement.bind(null, id)} label="Delete" variant="danger" confirm="Delete this announcement?" /> : null}
      />
      {templates.length ? (
        <nav className="mb-4 flex flex-wrap items-center gap-2 text-sm" aria-label="Start from a template">
          <span className="text-slate-500">Start from:</span>
          {templates.map((t) => (
            <Link
              key={t.id}
              href={`/admin/announcements/new?template=${t.id}`}
              className={`rounded-full border px-3 py-1 ${t.id === template?.id ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
            >
              {t.name}
            </Link>
          ))}
        </nav>
      ) : null}
      <ActionForm key={template?.id ?? "blank"} action={saveAnnouncement.bind(null, isNew ? null : id)}>
        <Field label="Title" name="title">
          <Input name="title" defaultValue={row?.title} />
          <FieldError name="title" />
        </Field>
        <Field label="Type" name="typeId" hint="Kinds of announcement are listed under Announcement types.">
          <Select name="typeId" options={types.map((t) => ({ value: t.id, label: t.name }))} placeholder="— None —" defaultValue={row?.typeId ?? ""} />
        </Field>
        <Field label="Message" name="body">
          <RichTextEditor name="body" rows={8} initialHtml={editorHtml(row?.body, row?.bodyHtml)} />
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
        <AnnouncementAccessFields
          idPrefix="announcement"
          options={groups}
          access={found?.access ?? "PRIVATE"}
          shares={
            found
              ? {
                  shareAllTechnicians: found.shareAllTechnicians,
                  technicianGroupIds: found.shares.flatMap((s) => (s.technicianGroupId ? [s.technicianGroupId] : [])),
                  userGroupIds: found.shares.flatMap((s) => (s.userGroupId ? [s.userGroupId] : [])),
                }
              : undefined
          }
        />
        <Checkbox name="isBanner" label="Show as a banner across the top of every page while it runs" defaultChecked={found?.isBanner ?? false} />
        <Field label="Priority" name="priorityId">
          <Select name="priorityId" options={priorities.map((p) => ({ value: p.id, label: p.name }))} placeholder="— None —" defaultValue={found?.priorityId ?? ""} />
        </Field>
      </ActionForm>
    </div>
  );
}
