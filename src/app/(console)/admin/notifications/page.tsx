import { DateTime } from "luxon";
import Link from "next/link";
import { Badge, Card, Input, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NOTIFICATION_EVENTS, NOTIFICATION_MODULES, pickedFor, ruleText, type NotificationModule } from "@/lib/requests/notification-events";
import { mailColours } from "@/lib/mail/mail-colours";
import { saveCustomerMailStart, saveJunkFilter, saveMailLook } from "./actions";
import { MailLookFields } from "./mail-look-fields";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues } from "@/lib/requests/criteria-chosen";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { CriteriaEditor } from "@/components/criteria-editor";
import { ActionForm, FieldError } from "@/components/action-form";

export default async function NotificationsPage({ searchParams }: PageProps<"/admin/notifications">) {
  await requireAdmin("admin.automation");
  const sp = await searchParams;
  const mod = (Object.keys(NOTIFICATION_MODULES).includes(String(sp.module)) ? String(sp.module) : "request") as NotificationModule;
  const rows = await db.notificationTemplate.findMany();
  const events = NOTIFICATION_EVENTS.filter((e) => (e.module ?? "request") === mod);
  const junk = (await getSetting("notifications")).junkCriteria;
  const look = await getSetting("mailLook");
  const { raisedFrom } = await getSetting("customerMail");
  const { accent } = await getSetting("appearance");
  return (
    <div>
      <PageHeader title="Notification rules" description="Emails sent automatically when something happens. Switch each one on or off and edit its text." />
      <nav className="mb-3 flex flex-wrap gap-2 text-sm" aria-label="Modules">
        {(Object.keys(NOTIFICATION_MODULES) as NotificationModule[]).map((m) => (
          <Link key={m} href={m === "request" ? "/admin/notifications" : `/admin/notifications?module=${m}`} className={`rounded-md px-3 py-1 ${mod === m ? "bg-indigo-50 text-indigo-800" : "hover:bg-slate-100"}`}>
            {NOTIFICATION_MODULES[m]}
          </Link>
        ))}
      </nav>
      <Table head={["Event", "Sent to", "Subject", "Status"]}>
        {events.map((e) => {
          const row = rows.find((r) => r.event === e.event);
          return (
            <tr key={e.event} className="hover:bg-slate-50">
              <Td>
                <Link href={`/admin/notifications/${encodeURIComponent(e.event)}`} className="font-medium text-indigo-700 hover:underline">
                  {e.label}
                </Link>
              </Td>
              <Td>
                {e.audience}
                {e.pick && !pickedFor(e, row ?? null).length ? <span className="ml-1 text-[0.8rem] text-amber-700">(nobody picked yet)</span> : null}
              </Td>
              <Td className="text-slate-600">{ruleText(e, row ?? null).subject}</Td>
              <Td>
                {e.compose ? (
                  <Badge color="#2563eb">Template</Badge>
                ) : row?.enabled === false || (!row && e.defaultEnabled === false) ? (
                  <Badge color="#94a3b8">Off</Badge>
                ) : (
                  <Badge color="#16a34a">On</Badge>
                )}
              </Td>
            </tr>
          );
        })}
      </Table>
      {mod === "request" ? (
        <Card className="mt-6 p-4">
          <h2 className="mb-1 text-sm font-semibold">Colours of the mails to customers</h2>
          <p className="mb-3 text-xs text-slate-500">Every mail to a requester has a banner with your logo, and a button. They use your organisation&apos;s colour (Setup &gt; Appearance and navigation) unless you pick your own here.</p>
          <ActionForm action={saveMailLook} submitLabel="Save colours">
            <MailLookFields own={look.main !== null} colours={mailColours(look, accent)} organisation={mailColours({ main: null, mark: null }, accent)} name={(await getSetting("instance")).name} />
          </ActionForm>
        </Card>
      ) : null}
      {mod === "request" ? (
        <Card className="mt-6 p-4">
          <h2 className="mb-1 text-sm font-semibold">Old requests</h2>
          <p className="mb-3 text-xs text-slate-500">Customers get no automatic mail about requests raised before this day, so your team can assign, close and tidy up old ones quietly. What a technician writes to the customer is still sent, and so are the mails to your team. Leave it empty for no limit.</p>
          <ActionForm action={saveCustomerMailStart} submitLabel="Save date">
            <label className="block text-sm">
              <span className="mb-1 block">Mail customers about requests raised from</span>
              <Input name="raisedFrom" type="date" defaultValue={raisedFrom ?? ""} max={DateTime.now().setZone(appTimeZone()).toISODate()!} className="w-44" />
              <FieldError name="raisedFrom" />
            </label>
          </ActionForm>
        </Card>
      ) : null}
      {mod === "request" ? (
        <Card className="mt-6 p-4">
          <h2 className="mb-1 text-sm font-semibold">Junk notification filter</h2>
          <p className="mb-3 text-xs text-slate-500">Requests matching these conditions send no email notifications at all (for example automated alerts from monitoring tools). Leave it empty to filter nothing.</p>
          <ActionForm action={saveJunkFilter} submitLabel="Save filter">
            <CriteriaEditor name="junkCriteria" initial={junk} options={await withChosenValues(await loadRequestOptions(), junk)} customFields={await criteriaCustomFields()} />
            <FieldError name="junkCriteria" />
          </ActionForm>
        </Card>
      ) : null}
    </div>
  );
}
