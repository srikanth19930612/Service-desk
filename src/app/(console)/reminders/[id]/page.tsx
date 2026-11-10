import Link from "next/link";
import { notFound } from "next/navigation";
import { ReminderForm } from "@/components/reminders";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { myReminder } from "@/lib/reminders";
import { formatDateTime } from "@/lib/time";

/** Editing one of the person's own reminders (the pencil in the reminder lists). */
export default async function EditReminderPage({ params }: PageProps<"/reminders/[id]">) {
  const user = await requireUser();
  const reminder = await myReminder(user.id, (await params).id);
  if (!reminder) notFound();
  return (
    <div className="mx-auto max-w-xl space-y-3 p-4 md:p-6">
      <Link href="/reminders" className="text-[0.8667rem] text-indigo-700 hover:underline">
        ← My reminders
      </Link>
      <Card className="p-4">
        <h1 className="mb-1 text-[1.0667rem] text-sd-text">Edit reminder</h1>
        <p className="mb-3 text-[0.8rem] text-sd-muted">
          {reminder.completedAt ? `Completed ${formatDateTime(reminder.completedAt)}.` : "Open."} A new date or a new email choice makes it ring again.
        </p>
        <ReminderForm reminder={reminder} idPrefix="edit-reminder" />
      </Card>
    </div>
  );
}
