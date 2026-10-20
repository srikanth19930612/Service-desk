import { HomeTabs } from "@/components/home-tabs";
import { ReminderForm, ReminderTable, ReminderToolbar } from "@/components/reminders";
import { ListScreen, Paging, ViewSelector } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { myReminders, readReminderState, type ReminderState } from "@/lib/reminders";
import { getSetting } from "@/lib/settings";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;
const FORM = "reminders-bulk";

/** The reference's views of the Home Reminders tab. */
const VIEWS: Record<ReminderState, string> = { all: "All reminders", completed: "Completed reminders", open: "Incomplete reminders" };

/** The Home module's Reminders tab: the person's own reminders, open ones until they complete them. */
export default async function RemindersPage({ searchParams }: PageProps<"/reminders">) {
  const user = await requireUser();
  const sp = await searchParams;
  const view = sp.view === undefined ? "all" : readReminderState(sp.view);
  const [all, settings, itsm] = await Promise.all([myReminders(user.id, { state: view, take: 200 }), getSetting("requests"), getSetting("itsm")]);
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const page = Math.min(pages, pageNumber(sp.page));
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <ListScreen
      above={<HomeTabs />}
      selector={
        <ViewSelector
          title={VIEWS[view]}
          label="Reminder views"
          current={view}
          views={(Object.keys(VIEWS) as ReminderState[]).map((v) => ({ key: v, label: VIEWS[v], href: `/reminders?view=${v}` }))}
        />
      }
      toolbar={<ReminderToolbar formId={FORM} newForm={<ReminderForm />} />}
      paging={<Paging total={all.length} page={page} size={PAGE_SIZE} hrefFor={(n) => `/reminders?view=${view}&page=${n}`} />}
      below={<p className="text-[0.8rem] text-sd-muted">Your bell shows each one when it is due, and you get an email if you asked for one. Only you see your reminders.</p>}
    >
      <ReminderTable rows={rows} settings={settings} prefixes={itsm} formId={FORM} />
    </ListScreen>
  );
}
