// Phase 294: a stored item (a rule's action) that no longer reads, in words for the warning above
// the editor: its values in the order given, or all of them. Pure.

/** The item's values in words, at most 120 characters ("set statusId s1"). */
export function describeStored(item: unknown, keys?: readonly string[]): string {
  if (!item || typeof item !== "object" || Array.isArray(item)) return String(item ?? "").slice(0, 120) || "(empty)";
  const o = item as Record<string, unknown>;
  const words = (keys ?? Object.keys(o))
    .map((k) => o[k])
    .filter((v) => v !== undefined && v !== null && v !== "")
    .map((v) => (Array.isArray(v) ? v.map(String).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)))
    .filter((w) => w !== "");
  return (words.join(" ") || JSON.stringify(item)).slice(0, 120);
}
