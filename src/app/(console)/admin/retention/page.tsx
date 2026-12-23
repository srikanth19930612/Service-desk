import Link from "next/link";
import { ActionForm, ConfirmLinesBox, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { CLEAN_UP_TIMES, MAX_RETENTION_DAYS, retentionSettings, SYSTEM_LOG_MIN_DAYS } from "@/lib/retention";
import { saveRetention } from "./actions";

const daysInput = (name: string, value: number, min = 1) => (
  <Input id={name} name={name} type="number" min={min} max={MAX_RETENTION_DAYS} step={1} defaultValue={value} required className="w-32" />
);

/**
 * Phase 381: Setup > Data retention. How long the worker's clean-ups keep the trash, bell
 * notifications and the System log, and what is kept with no time limit.
 */
export default async function RetentionPage() {
  await requireAdmin("admin.data");
  const s = await retentionSettings();

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Data retention" description="How long the clean-ups keep things before deleting them for good. Each period is in days, from 1 to 3650 (ten years)." />

      <Card className="p-5">
        <ActionForm action={saveRetention}>
          <section aria-labelledby="trash-title" className="space-y-3">
            <h2 id="trash-title" className="font-semibold">
              Trash
            </h2>
            <Field label="Keep in the trash for (days)" name="trashDays" hint={`Contracts, projects, project milestones and purchase orders in the trash are deleted for good this long after they went, at ${CLEAN_UP_TIMES.trash}.`}>
              {daysInput("trashDays", s.trashDays)}
              <FieldError name="trashDays" />
            </Field>
          </section>
          <section aria-labelledby="notifications-title" className="space-y-3">
            <h2 id="notifications-title" className="font-semibold">
              Bell notifications
            </h2>
            <Field label="Keep read notifications for (days)" name="notificationReadDays" hint={`Deleted at ${CLEAN_UP_TIMES.hourly}.`}>
              {daysInput("notificationReadDays", s.notificationReadDays)}
              <FieldError name="notificationReadDays" />
            </Field>
            <Field label="Keep all notifications for (days)" name="notificationUnreadDays" hint="Read or not. At least as long as read ones.">
              {daysInput("notificationUnreadDays", s.notificationUnreadDays)}
              <FieldError name="notificationUnreadDays" />
            </Field>
          </section>
          <section aria-labelledby="log-title" className="space-y-3">
            <h2 id="log-title" className="font-semibold">
              System log
            </h2>
            <Field
              label="Keep System log entries for (days)"
              name="systemLogDays"
              hint={`At least ${SYSTEM_LOG_MIN_DAYS} days: security rules ask for that much, and nobody can delete an entry sooner. Older ones are deleted at ${CLEAN_UP_TIMES.hourly}.`}
            >
              {daysInput("systemLogDays", s.systemLogDays, SYSTEM_LOG_MIN_DAYS)}
              <FieldError name="systemLogDays" />
            </Field>
          </section>
          <ConfirmLinesBox field="shorten" title="Saving deletes these for good" name="confirmDelete" label="Save anyway and delete them at the next clean-ups" />
        </ActionForm>
      </Card>

      <section aria-labelledby="forever-title">
        <Card className="space-y-2 p-5">
          <h2 id="forever-title" className="font-semibold">
            Kept with no time limit
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-[0.875rem] text-slate-700">
            <li>Requests, problems, changes, releases, projects, assets and contracts not in the trash, with their conversations, notes, history and attachments.</li>
            <li>Mail received and sent, and the audit log.</li>
            <li>
              Closed requests can be archived after a number of days in{" "}
              <Link href="/admin/request-settings" className="text-indigo-700 hover:underline">
                Request settings
              </Link>
              : archived requests become read-only and are not deleted.
            </li>
            <li>
              How long backups are kept is set in{" "}
              <Link href="/admin/backups" className="text-indigo-700 hover:underline">
                Backups
              </Link>
              .
            </li>
          </ul>
        </Card>
      </section>
    </div>
  );
}
