export type ReportGroup = { name: string; items: { href: string; name: string; about: string }[] };

/** The reports every word of `q` is found in (name, description or folder), without the folders left empty. Pure. */
export function matchReports(groups: ReportGroup[], q: string): ReportGroup[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  return groups.map((g) => ({ ...g, items: g.items.filter((r) => words.every((w) => `${r.name} ${r.about} ${g.name}`.toLowerCase().includes(w))) })).filter((g) => g.items.length);
}
