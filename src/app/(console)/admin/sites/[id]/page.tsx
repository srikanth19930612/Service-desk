import { appTimeZone } from "@/lib/time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { deleteSite, saveSite } from "../actions";

export default async function SiteEdit({ params }: PageProps<"/admin/sites/[id]">) {
  await requireAdmin("admin.organization");
  const { id } = await params;
  const isNew = id === "new";
  const [site, regions, hours, holidays] = await Promise.all([
    isNew ? null : db.site.findUnique({ where: { id } }),
    db.region.findMany({ orderBy: { name: "asc" } }),
    db.operationalHours.findMany({ orderBy: { name: "asc" } }),
    db.holidayGroup.findMany({ orderBy: { name: "asc" } }),
  ]);
  if (!isNew && !site) notFound();
  const timeZones = ["UTC", ...Intl.supportedValuesOf("timeZone")].map((tz) => ({ value: tz, label: tz }));
  const opt = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));

  return (
    <div>
      <Link href="/admin/sites" className="text-sm text-indigo-700 hover:underline">
        ← Sites
      </Link>
      <PageHeader
        title={isNew ? "New site" : site!.name}
        actions={
          !isNew ? (
            <ConfirmButton action={deleteSite.bind(null, id)} label="Delete" variant="danger" confirm="Delete this site?" />
          ) : null
        }
      />
      <ActionForm action={saveSite.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={site?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={site?.description ?? undefined} />
        </Field>
        <Field label="Time zone" name="timeZone">
          <Select name="timeZone" options={timeZones} defaultValue={site?.timeZone ?? appTimeZone()} />
          <FieldError name="timeZone" />
        </Field>
        <Field label="Region" name="regionId">
          <Select name="regionId" options={opt(regions)} placeholder="— None —" defaultValue={site?.regionId ?? ""} />
        </Field>
        <Field label="Operational hours" name="operationalHoursId" hint="Used for SLA due dates at this site.">
          <Select
            name="operationalHoursId"
            options={opt(hours)}
            placeholder="— Default —"
            defaultValue={site?.operationalHoursId ?? ""}
          />
        </Field>
        <Field label="Holiday group" name="holidayGroupId">
          <Select name="holidayGroupId" options={opt(holidays)} placeholder="— Default —" defaultValue={site?.holidayGroupId ?? ""} />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={site?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
