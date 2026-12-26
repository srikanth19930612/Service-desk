// Phase 460: one customer written in different ways. "Example Traders Pvt. Ltd.", "EXAMPLE TRADERS
// PRIVATE LIMITED" and "M/s Example Traders" are one company; "Example (Hotels)" and "Example
// (Foods)" are two. A name that fits two customers is never guessed at. Pure.

/** Words that say what kind of company it is, not which one. */
const LEGAL = new Set(["ltd", "limited", "pvt", "private", "llp", "inc", "plc", "co", "company", "corp", "corporation"]);

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/^\s*m\/s\.?\s+/, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/ +/g, " ");
const words = (s: string) => {
  const all = plain(s).split(" ");
  return all.filter((w) => !LEGAL.has(w)).join(" ") || all.join(" ");
};

type Keys = { whole: string; outside: string; inside: string[] };
/** A name as it is compared: all of it, without what is in brackets, and each bracket by itself. */
function keysOf(name: string): Keys {
  const inside = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => words(m[1])).filter(Boolean);
  return { whole: words(name), outside: words(name.replace(/\([^)]*\)/g, " ")), inside };
}

export type Named = { name: string; code?: string | null };
export type Match<T> = { found: T } | { unclear: T[] } | null;

const one = <T>(hits: T[]): Match<T> => (hits.length === 1 ? { found: hits[0] } : hits.length ? { unclear: hits } : null);

/**
 * The customer a written name means: the same name, then the same name but for "Ltd", signs and
 * capitals or its short name, then a name that only one of the two explains in brackets
 * ("Example Electronics Limited (EEL)" for "EEL" or "Example Electronics").
 */
export function matchCustomer<T extends Named>(list: T[], written: string): Match<T> {
  const same = one(list.filter((c) => c.name.trim().toLowerCase() === written.trim().toLowerCase()));
  if (same) return same;
  const w = keysOf(written);
  if (!w.whole) return null;
  const close = one(list.filter((c) => keysOf(c.name).whole === w.whole || (c.code && plain(c.code) === plain(written))));
  if (close) return close;
  return one(
    list.filter((c) => {
      const k = keysOf(c.name);
      // Both say something in brackets, and not the same: two companies.
      if (k.inside.length && w.inside.length) return false;
      if (k.inside.length) return k.outside === w.whole || k.inside.includes(w.whole);
      return w.inside.length ? w.outside === k.whole || w.inside.includes(k.whole) : false;
    }),
  );
}
