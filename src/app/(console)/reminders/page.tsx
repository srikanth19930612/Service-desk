import { Card, PageHeader } from "@/components/ui";
import { ReminderForm, ReminderList } from "@/components/reminders";
import { requireUser } from "@/lib/auth/session";
import { myReminders } from "@/lib/reminders";
import { getSetting } from "@/lib/settings";

export default async function RemindersPage() {
  const user = await requireUser();
  const [rows, settings] = await Promise.all([myReminders(user.id, { take: 200 }), getSetting("requests")]);
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="My reminders" description="You get an email and a notice when each one is due. Only you see your reminders." />
      <Card className="p-4">
        <ReminderForm />
      </Card>
      <Card className="p-4">
        <ReminderList rows={rows} settings={settings} />
      </Card>
    </div>
  );
}
