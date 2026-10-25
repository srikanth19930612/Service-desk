import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { instanceSettings, logoUrl, WEEK_START_LABELS, type WeekStart } from "@/lib/instance";
import { currencyName } from "@/lib/currencies";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { DATE_TIME_FORMATS } from "@/lib/date-format";
import { formatReportDate } from "@/lib/reports/format";
import { saveInstanceAction } from "./actions";
import Image from "next/image";

export default async function InstanceSettingsPage() {
  await requireAdmin("admin.organization");
  const [instance, ops] = await Promise.all([instanceSettings(), getSetting("operations")]);
  const now = new Date();
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Instance settings" description="The desk's name, description and logo, and the day weeks start on." />
      <ActionForm action={saveInstanceAction}>
        <Field label="Name" name="name" hint="Shown in the top bar, on the sign-in page, in page titles and at the foot of the mails sent.">
          <Input name="name" defaultValue={instance.name} maxLength={80} />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" rows={2} maxLength={500} defaultValue={instance.description} />
        </Field>
        <Field label="Logo" name="logo" hint="PNG, JPEG, GIF or WebP, 512 KB at most. Shown in the top bar and on the sign-in page.">
          {instance.logo ? (
            <div className="mb-2 flex items-center gap-3">
              <Image src={logoUrl(instance.logo)} alt="Current logo" width={192} height={40} unoptimized className="h-10 w-auto max-w-[12rem] rounded border border-slate-200 bg-white object-contain p-1" />
              <Checkbox name="removeLogo" label="Remove the logo" />
            </div>
          ) : null}
          <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="block text-sm" />
          <FieldError name="logo" />
        </Field>
        <Field label="Start day of the week" name="startOfWeek" hint="Weeks in the scheduler, timesheets and the maintenance calendar start on this day.">
          <Select name="startOfWeek" defaultValue={instance.startOfWeek} options={(Object.keys(WEEK_START_LABELS) as WeekStart[]).map((k) => ({ value: k, label: WEEK_START_LABELS[k] }))} />
        </Field>
        <Field label="Date and time format" name="dateTimeFormat" hint="How dates and times show on every page and in the mails sent. Reports have their own formats (Report settings).">
          <Select
            name="dateTimeFormat"
            defaultValue={instance.dateTimeFormat}
            options={DATE_TIME_FORMATS.map((f) => ({
              value: f,
              label: f === "default" ? `Standard: ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: appTimeZone() }).format(now)}` : formatReportDate(now, f, appTimeZone()),
            }))}
          />
        </Field>
      </ActionForm>
      <dl className="grid gap-3 rounded border border-sd-border bg-white p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Time zone</dt>
          <dd>{appTimeZone()}</dd>
          <dd className="text-xs text-slate-500">Set in the server configuration (APP_TIME_ZONE).</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-slate-500">Currency</dt>
          <dd>
            {currencyName(ops.currency)} ({ops.currency})
          </dd>
          <dd className="text-xs">
            <Link href="/admin/currencies" className="text-indigo-700 hover:underline">
              Exchange rates
            </Link>
          </dd>
        </div>
      </dl>
    </div>
  );
}
