import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { KeptEntries } from "@/components/kept-entries";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { groupFormMember } from "@/lib/group-members";
import { deleteTechnicianGroup, saveTechnicianGroup } from "../actions";

const NOTICES = [
  ["notifyNew", "When a new request is added to this group"],
  ["notifyUnpicked", "When a request in this group is left unpicked"],
  ["notifyUpdated", "When a request in this group is updated"],
] as const;

export default async function TechnicianGroupEdit({ params }: PageProps<"/admin/technician-groups/[id]">) {
  await requireAdmin("admin.users");
  const { id } = await params;
  const isNew = id === "new";
  const group = isNew ? null : await db.technicianGroup.findUnique({ where: { id }, include: { members: { include: { user: { select: { id: true, name: true, isActive: true, userType: true } } } } } });
  // Phase 293: the group's own site stays listed (marked) once switched off, so a save keeps it.
  const [sites, technicians] = await Promise.all([
    db.site.findMany({ where: listedOrChosen({ isActive: true }, group?.siteId ? [group.siteId] : []), orderBy: { name: "asc" } }),
    // The technicians to tick (Phase 279: the save keeps the other members, see group-members.ts).
    db.user.findMany({ where: groupFormMember, orderBy: { name: "asc" } }),
  ]);
  if (!isNew && !group) notFound();
  const members = new Set(group?.members.map((m) => m.userId));
  // Phase 310: members the boxes cannot show (switched off, or no longer technicians), each with a Remove box.
  const kept = (group?.members ?? [])
    .filter((m) => !(m.user.isActive && m.user.userType === "TECHNICIAN"))
    .map((m) => ({ id: m.user.id, name: m.user.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const wait = group?.unpickedAfterMinutes ?? 60;

  return (
    <div>
      <PageHeader back={{ href: "/admin/technician-groups", label: "Technician groups" }}
        title={isNew ? "New technician group" : group!.name}
        actions={
          !isNew ? (
            <ConfirmButton action={deleteTechnicianGroup.bind(null, id)} label="Delete" variant="danger" confirm="Delete this group?" />
          ) : null
        }
      />
      <ActionForm action={saveTechnicianGroup.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={group?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={group?.description ?? undefined} />
        </Field>
        <Field label="Group email" name="email" hint="Optional: notifications for unassigned requests go here.">
          <Input name="email" type="email" defaultValue={group?.email ?? undefined} />
          <FieldError name="email" />
        </Field>
        <Field label="Site" name="siteId">
          <Select name="siteId" options={sites.map((s) => ({ value: s.id, label: choiceLabel(s.name, s.isActive) }))} placeholder="— All sites —" defaultValue={group?.siteId ?? ""} />
        </Field>
        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium">Members</legend>
          <KeptEntries
            entries={kept}
            intro="Also members, but switched off or no longer technicians (kept when you save, with their places on the lists to notify)."
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {technicians.map((t) => (
              <Checkbox key={t.id} name="memberIds" value={t.id} label={t.name} defaultChecked={members.has(t.id)} />
            ))}
            {technicians.length === 0 ? <p className="text-sm text-slate-500">No technicians yet.</p> : null}
          </div>
        </fieldset>
        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium">Technicians to notify</legend>
          <p className="mb-3 text-xs text-slate-500">
            Each notice also needs its rule on in Setup &gt; Notification rules &gt; Request. With nobody picked, it goes to the group email, or else to every member. Only members can be picked.
          </p>
          <div className="space-y-4">
            {NOTICES.map(([key, label]) => {
              const on = group ? group[key] : key !== "notifyUnpicked";
              const picked = group ? group[`${key}Ids`] : [];
              return (
                <div key={key} className="space-y-2">
                  <Checkbox name={key} label={label} defaultChecked={on} />
                  <label className="sr-only" htmlFor={`${key}Ids`}>
                    {label}: technicians
                  </label>
                  <select id={`${key}Ids`} name={`${key}Ids`} multiple defaultValue={picked} className="block h-20 w-full max-w-md rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem]">
                    {technicians.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  {key === "notifyUnpicked" ? (
                    <div className="flex flex-wrap items-end gap-2 text-sm">
                      <span className="pb-1.5">Notify after</span>
                      {(
                        [
                          ["unpickedDays", "Days", Math.floor(wait / 1440)],
                          ["unpickedHours", "Hours", Math.floor((wait % 1440) / 60)],
                          ["unpickedMinutes", "Minutes", wait % 60],
                        ] as const
                      ).map(([name, unit, value]) => (
                        <Field key={name} label={unit} name={name}>
                          <Input name={name} type="number" min={0} defaultValue={value} className="w-20" />
                        </Field>
                      ))}
                      <FieldError name="unpickedMinutes" />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </fieldset>
        <Checkbox name="isActive" label="Active" defaultChecked={group?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
