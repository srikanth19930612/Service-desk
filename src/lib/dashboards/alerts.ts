// Phase 387: the dashboard's alert levels, set in Setup > Dashboards > Alert levels. A number on
// the Helpdesk dashboard at or past its level shows as an alert at the top of "What stands out".
import { audit } from "@/lib/audit";
import { getSetting, saveSetting } from "@/lib/settings";
import { ALERT_KEYS, ALERT_METRICS, alertLevelsFromForm, type AlertLevels } from "./insights";

export const alertLevels = (): Promise<AlertLevels> => getSetting("dashboardAlerts");

/** Saves the levels from the Setup form; an audit entry names each change (none: nothing written). */
export async function saveAlertLevels(get: (name: string) => string | null, actor: { id: string }): Promise<{ ok: true; levels: AlertLevels } | { ok: false; error: string }> {
  const read = alertLevelsFromForm(get);
  if ("error" in read) return { ok: false, error: read.error };
  const before = await alertLevels();
  await saveSetting("dashboardAlerts", read.levels);
  const changed = ALERT_KEYS.filter((k) => before[k] !== read.levels[k]);
  if (changed.length) {
    await audit({
      actorId: actor.id,
      action: "update",
      entityType: "Setting.dashboardAlerts",
      changes: Object.fromEntries(changed.map((k) => [ALERT_METRICS[k].label, { from: before[k] ?? null, to: read.levels[k] ?? null }])),
    });
  }
  return { ok: true, levels: read.levels };
}
