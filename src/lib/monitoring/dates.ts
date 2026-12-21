// Phase 396: the dates an administrator wants warned about, as they are typed: one a line, the date
// first ("2027-03-01 Microsoft sign-in secret"). Pure.

export type WatchDate = { name: string; date: string };
export const MAX_WATCH_DATES = 20;

const realDay = (d: string) => {
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(d);
};

export function parseWatchDates(text: string): { ok: true; items: WatchDate[] } | { ok: false; errors: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const errors: string[] = [];
  const items: WatchDate[] = [];
  for (const line of lines) {
    const m = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(line);
    if (!m) errors.push(`"${line.slice(0, 60)}": start with the date as YYYY-MM-DD, then what ends that day.`);
    else if (!realDay(m[1])) errors.push(`"${line.slice(0, 60)}": there is no such day.`);
    else if (m[2].length > 100) errors.push(`"${line.slice(0, 60)}…": use 100 characters at most for the name.`);
    else items.push({ date: m[1], name: m[2] });
  }
  if (items.length > MAX_WATCH_DATES) errors.push(`Give at most ${MAX_WATCH_DATES} dates.`);
  return errors.length ? { ok: false, errors } : { ok: true, items: items.sort((a, b) => a.date.localeCompare(b.date)) };
}

export const watchDatesText = (items: WatchDate[]) => items.map((i) => `${i.date} ${i.name}`).join("\n");
