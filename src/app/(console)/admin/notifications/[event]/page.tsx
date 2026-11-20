import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { APPROVAL_PARTIES, CI_PEOPLE, MODULE_PLACEHOLDERS, NOTIFICATION_EVENTS, PLACEHOLDERS, pickedFor } from "@/lib/requests/notification-events";
import { resetTemplate, saveTemplate } from "../actions";

export default async function NotificationEdit({ params }: PageProps<"/admin/notifications/[event]">) {
  await requireAdmin("admin.automation");
  const event = decodeURIComponent((await params).event);
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) notFound();
  const row = await db.notificationTemplate.findUnique({ where: { event } });
  const picked = pickedFor(def, row);
  const technicianChoices = async () => (await db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 })).map((u) => ({ value: u.id, label: u.name }));
  const choices =
    def.pick === "technicians"
      ? await technicianChoices()
      : def.pick === "ciPeople"
        ? [...Object.entries(CI_PEOPLE).map(([value, label]) => ({ value, label })), ...(await technicianChoices())]
      : def.pick === "approvalParties"
        ? Object.entries(APPROVAL_PARTIES).map(([value, label]) => ({ value, label }))
        : def.pick === "changeRoles" || def.pick === "releaseRoles"
          ? (await db.stageRole.findMany({ where: { module: def.pick === "changeRoles" ? "CHANGE" : "RELEASE", isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { key: true, name: true } })).map((r) => ({ value: r.key, label: r.name }))
          : [];
  const mod = def.module ?? "request";
  const placeholders = mod === "request" ? PLACEHOLDERS : MODULE_PLACEHOLDERS[mod];

  return (
    <div>
      <PageHeader back={{ href: mod === "request" ? "/admin/notifications" : `/admin/notifications?module=${mod}`, label: "Notification rules" }}
        title={def.label}
        description={`Sent to: ${def.audience}`}
        actions={<ConfirmButton action={resetTemplate.bind(null, event)} label="Restore default text" confirm="Replace the text with the default?" />}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <ActionForm action={saveTemplate.bind(null, event)} className="space-y-4">
          {def.compose ? (
            <>
              <input type="hidden" name="enabled" value="on" />
              <p className="text-[0.8667rem] text-sd-muted">A template: people write and send this email themselves from the record, starting from this text.</p>
            </>
          ) : (
            <Checkbox name="enabled" label="Send this notification" defaultChecked={row?.enabled ?? def?.defaultEnabled !== false} />
          )}
          {def.pick ? (
            <fieldset className="rounded border border-sd-border p-3">
              <legend className="px-1 text-[0.8667rem] font-medium text-sd-text">{def.pick === "technicians" ? "Technicians to notify" : def.pick === "approvalParties" || def.pick === "ciPeople" ? "People to notify" : def.pick === "releaseRoles" ? "Release roles to notify" : "Change roles to notify"}</legend>
              {choices.length ? (
                <div className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
                  {choices.map((c) => (
                    <Checkbox key={c.value} name="recipients" value={c.value} label={c.label} defaultChecked={picked.includes(c.value)} />
                  ))}
                </div>
              ) : (
                <p className="text-[0.8rem] text-sd-muted">Nothing to pick yet.</p>
              )}
              <p className="mt-2 text-[0.8rem] text-sd-muted">Nobody is told until someone is picked. Whoever makes the change is never told about it.</p>
            </fieldset>
          ) : null}
          {def.days ? (
            <Field
              label={`${def.days} (${def.unit ?? "days"})`}
              name="leadDays"
              hint={def.daysHint ? def.daysHint : def.unit === "hours" ? "Empty or 0: one hour before." : def.when ? "Empty or 0: on the date itself." : "Empty or 0: this notice is not sent."}
            >
              <div className="flex items-center gap-2">
                <div className="w-28">
                  <Input name="leadDays" type="number" min={0} max={365} defaultValue={row?.leadDays ?? ""} />
                </div>
                {def.when ? (
                  <div className="w-36">
                    <label className="sr-only" htmlFor="leadAfter">
                      Before or after the date
                    </label>
                    <Select
                      id="leadAfter"
                      name="leadAfter"
                      options={[
                        { value: "before", label: "before" },
                        { value: "after", label: "after" },
                      ]}
                      defaultValue={row?.leadAfter ? "after" : "before"}
                    />
                  </div>
                ) : null}
              </div>
              <FieldError name="leadDays" />
            </Field>
          ) : null}
          {def.repeat ? (
            <Field label={`${def.repeat} (days)`} name="repeatDays" hint={def.when ? "Empty: once only. Reminders stop when the assets are returned." : "Empty: every day."}>
              <div className="w-36">
                <Select name="repeatDays" options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))} placeholder="—" defaultValue={row?.repeatDays ? String(row.repeatDays) : ""} />
              </div>
              <FieldError name="repeatDays" />
            </Field>
          ) : null}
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
