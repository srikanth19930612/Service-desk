// Phase 421: what a customers action did, carried in the address to the page shown next, so the
// words stay when the button that did it is gone. Only counts travel: the page writes the sentence.

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2-1" for two people and one request. */
export const linkedParam = (r: { people: number; requests: number }) => `${r.people}-${r.requests}`;
/** "1-2-3-4" for customers, sites, people and requests. */
export const madeParam = (r: { customers: number; sites: number; people: number; requests: number }) => `${r.customers}-${r.sites}-${r.people}-${r.requests}`;

const numbers = (value: string | string[] | undefined, howMany: number): number[] | null => {
  if (typeof value !== "string" || !new RegExp(`^\\d{1,7}(-\\d{1,7}){${howMany - 1}}$`).test(value)) return null;
  return value.split("-").map(Number);
};

/** The sentence for ?linked=, or null when the address carries none. */
export function linkedNotice(value: string | string[] | undefined): string | null {
  const n = numbers(value, 2);
  return n ? `Linked ${count(n[0], "person", "people")} and marked ${count(n[1], "request", "requests")}.` : null;
}

/** The sentence for ?made=, or null when the address carries none. */
export function madeNotice(value: string | string[] | undefined): string | null {
  const n = numbers(value, 4);
  return n ? `Made ${count(n[0], "customer", "customers")} from ${count(n[1], "site", "sites")}; ${count(n[2], "person", "people")} and ${count(n[3], "request", "requests")} now belong to them.` : null;
}