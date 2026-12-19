import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { saveChatSettings } from "./actions";

/** Phase 345: Setup › Live chat (the reference's Apps & Add-ons › Chat Settings › Live Chat Configuration). */
export default async function ChatSettingsPage() {
  await requireAdmin("admin.portal");
  const [s, technicians, groups] = await Promise.all([
    getSetting("chat"),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const reps = new Set(s.representativeIds);
  const chosenGroups = new Set(s.groupIds);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Live chat"
        description="Requesters chat with the desk from the portal. Only the representatives named here answer chats, on the Live chat page; a requester can start a chat only while one of them is online. Chat sends no email."
      />
      <Card className="p-5">
        <ActionForm action={saveChatSettings} className="space-y-5">
          <Checkbox name="enabled" defaultChecked={s.enabled} label="Turn on live chat in the portal" />
          <Field label="Chat button in the portal" name="placement">
            <Select
              name="placement"
              defaultValue={s.placement}
              options={[
                { value: "docked", label: "Docked: a floating button in the corner" },
                { value: "footer", label: "Footer: a link at the bottom of every page" },
              ]}
            />
          </Field>
          <Field label="Chat representatives" name="representativeIds" hint="Click each one you want; click again to take it off. Only these technicians answer chats.">
            <select id="representativeIds" name="representativeIds" multiple defaultValue={[...reps]} className="mt-1 block h-56 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm">
              {technicians.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.email})
                </option>
              ))}
            </select>
            <FieldError name="representativeIds" />
          </Field>
          <fieldset>
            <legend className="text-[0.8125rem] font-semibold text-sd-text">Teams requesters choose from</legend>
            <p className="mt-1 text-xs text-sd-muted">
              With teams ticked, a requester picks one and only its representatives (members of that technician group) see the chat. With none, every
              representative sees every chat.
            </p>
            <div className="mt-2 grid gap-1 sm:grid-cols-3">
              {groups.map((g) => (
                <Checkbox key={g.id} name="groupIds" value={g.id} defaultChecked={chosenGroups.has(g.id)} label={g.name} />
              ))}
            </div>
            <FieldError name="groupIds" />
          </fieldset>
        </ActionForm>
      </Card>
    </div>
  );
}
