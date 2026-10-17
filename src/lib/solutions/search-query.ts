/**
 * Turns free text into an OR tsquery of its words ("vpn | connect | home"). Only letters and
 * digits survive, so user input can never inject tsquery syntax. Stop words are dropped by
 * Postgres. Returns null when nothing searchable is left.
 */
export function anyWordQuery(q: string) {
  const words = (q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length >= 2).slice(0, 12);
  return words.length ? [...new Set(words)].join(" | ") : null;
}
