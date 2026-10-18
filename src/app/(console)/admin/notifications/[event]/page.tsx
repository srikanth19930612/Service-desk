import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { MODULE_PLACEHOLDERS, NOTIFICATION_EVENTS, PLACEHOLDERS } from "@/lib/requests/notification-events";
import { resetTemplate, saveTemplate } from "../actions";

export default async function NotificationEdit({ params }: PageProps<"/admin/notifications/[event]">) {
  await requireAdmin("admin.automation");
  const event = decodeURIComponent((await params).event);
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) notFound();
  const row = await db.notificationTemplate.findUnique({ where: { event } });
  const mod = def.module ?? "request";
  const placeholders = mod === "request" ? PLACEHOLDERS : MODULE_PLACEHOLDERS[mod];

  return (
    <div>
      <Link href={mod === "request" ? "/admin/notifications" : `/admin/notifications?module=${mod}`} className="text-sm text-indigo-700 hover:underline">
        ← Notification rules
      </Link>
      <PageHeader
        title={def.label}
        description={`Sent to: ${def.audience}`}
        actions={<ConfirmButton action={resetTemplate.bind(null, event)} label="Restore default text" confirm="Replace the text with the default?" />}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <ActionForm action={saveTemplate.bind(null, event)} className="space-y-4">
          <Checkbox name="enabled" label="Send this notification" defaultChecked={row?.enabled ?? true} />
          <Field label="Subject" name="subject">
            <Input name="subject" defaultValue={row?.subject ?? def.subject} />
            <FieldError name="subject" />
          </Field>
          <Field label="Message" name="body">
            <Textarea name="body" rows={14} defaultValue={row?.body ?? def.body} className="font-mono text-xs" />
            <FieldError name="body" />
          </Field>
        </ActionForm>
        <Card className="h-fit p-4 text-xs">
          <h2 className="mb-2 text-sm font-semibold">Placeholders</h2>
          <ul className="space-y-1">
            {Object.entries(placeholders).map(([k, v]) => (
              <li key={k}>
                <code className="rounded bg-slate-100 px-1">{`{{${k}}}`}</code> <span className="text-slate-500">{v}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
