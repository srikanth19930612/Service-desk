import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Card, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { DASHBOARDS_ADMIN_AREA } from "@/lib/dashboard-defaults";
import { alertLevels } from "@/lib/dashboards/alerts";
import { ALERT_KEYS, ALERT_METRICS } from "@/lib/dashboards/insights";
import { saveAlertLevelsAction } from "./actions";

const HINT: Record<(typeof ALERT_KEYS)[number], string> = {
  overdue: "Open requests past their resolution target. Alerts at this number or more.",
  unassigned: "Open requests no technician has picked up. Alerts at this number or more.",
  backlog: "All open requests. Alerts at this number or more.",
  receivedToday: "Requests raised since midnight. Alerts at this number or more.",
  withinTarget: "Share of the requests resolved in the last 7 days that met their resolution target, in %. Alerts below this share.",
};

/**
 * Phase 387: Setup > Dashboards > Alert levels. A number on the Helpdesk dashboard at or past its
 * level shows as an alert at the top of "What stands out", for everyone who sees that widget.
 */
export default async function AlertLevelsPage() {
  await requireAdmin(DASHBOARDS_ADMIN_AREA);
  const levels = await alertLevels();
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader
        title="Dashboard alert levels"
        description="When a number on the Helpdesk dashboard reaches its level, the dashboard's What stands out widget shows it as an alert at the top. Each person's dashboard counts the requests they may see, with its site, group and filters, so an alert always matches the numbers beside it. Leave a level blank for no alert."
      />
      <p className="text-[0.8125rem]">
        <Link href="/admin/dashboards" className="text-indigo-700 hover:underline">
          Standard dashboard layouts
        </Link>
      </p>
      <Card className="p-5">
        <ActionForm action={saveAlertLevelsAction}>
          {ALERT_KEYS.map((k) => (
            <Field key={k} label={ALERT_METRICS[k].label} name={k} hint={HINT[k]}>
              <Input id={k} name={k} type="number" min={1} max={ALERT_METRICS[k].unit === "percent" ? 100 : 1_000_000} step={1} defaultValue={levels[k] ?? ""} className="w-32" />
            </Field>
          ))}
        </ActionForm>
      </Card>
    </div>
  );
}
