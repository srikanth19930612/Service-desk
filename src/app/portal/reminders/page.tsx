import { notFound } from "next/navigation";
import { ReminderTable, ReminderToolbar } from "@/components/reminders";
import { ListScreen, Paging, ViewSelector } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { myReminders, readReminderState, type ReminderState } from "@/lib/reminders";
import { getSetting } from "@/lib/settings";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;
const FORM = "portal-reminders-bulk";
const VIEWS: Record<ReminderState, string> = { all: "All reminders", completed: "Completed reminders", open: "Incomplete reminders" };

/** The requester's reminders, set from their requests. */
export default async function PortalReminders({ searchParams }: PageProps<"/portal/reminders">) {
  const user = await requireUser();
  if (!(await getSetting("portal")).requesterReminders) notFound();
  const sp = await searchParams;
  const view = sp.view === undefined ? "all" : readReminderState(sp.view);
  const [all, settings, itsm] = await Promise.all([myReminders(user.id, { state: view, take: 200 }), getSetting("requests"), getSetting("itsm")]);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const page = Math.min(pages, pageNumber(sp.page));
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <ListScreen
      selector={
        <ViewSelector
          title={VIEWS[view]}
          label="Reminder views"
          current={view}
          views={(Object.keys(VIEWS) as ReminderState[]).map((v) => ({ key: v, label: VIEWS[v], href: `/portal/reminders?view=${v}` }))}
        />
      }
      toolbar={<ReminderToolbar formId={FORM} />}
      paging={<Paging total={all.length} page={page} size={PAGE_SIZE} hrefFor={(n) => `/portal/reminders?view=${view}&page=${n}`} />}
      below={<p className="text-[0.8rem] text-sd-muted">Your bell shows each one when it is due, and we email you if you asked for it. Set them from one of your requests.</p>}
    >
      <ReminderTable rows={rows} settings={settings} prefixes={itsm} formId={FORM} portal />
    </ListScreen>
  );
}
