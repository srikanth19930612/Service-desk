// Phase 405: field filters in the search ("status: open requester: lee created date after:
// 2026-12-01"). Only the names in search-hints.ts are filters; any other word before a colon
// ("error: disk full") stays ordinary text. A filter's value runs to the next filter or the end
// of the query, or is the text between double quotes. The result is what the request list
// already understands: column searches (cs_status, cs_requester...) and a closed span of created
// days, so "Show all" opens that list with the same filters. Pure but for nothing: `today` is given.
import { CREATED_FROM_DAY, createdWords, daysValue, isDay, shiftDay } from "@/lib/requests/created-span";
import { SEARCH_FILTERS, type SearchFilterDef, type SearchFilterKey } from "@/lib/search-hints";

/** The request list's column searches a filter can set (a subset of COLUMN_SEARCH in requests/queries.ts). */
export type FilterColumn = "id" | "status" | "requester" | "technician" | "group" | "priority" | "category" | "site";
const COLUMNS: FilterColumn[] = ["id", "status", "requester", "technician", "group", "priority", "category", "site"];
const COLUMN_LABEL: Record<FilterColumn, string> = {
  id: "Request id",
  status: "Status",
  requester: "Requester",
  technician: "Technician",
  group: "Group",
  priority: "Priority",
  category: "Category",
  site: "Site",
};
const isColumn = (k: SearchFilterKey): k is FilterColumn => (COLUMNS as string[]).includes(k);

export type ParsedSearch = {
  /** The words left once the filters are taken out; the whole query when it has none. */
  words: string;
  /** Column searches of the request list, by column. */
  cs: Partial<Record<FilterColumn, string>>;
  /** Created days as the request list reads them: "", a day, or "first..last". */
  created: string;
  /** Each filter in words, for the results page. */
  applied: string[];
  /** What could not be read. A query with errors is not searched. */
  errors: string[];
};

/** True when the query holds a field filter. */
export const hasFilters = (p: ParsedSearch) => Object.keys(p.cs).length > 0 || p.created !== "";

/** The longest value a column search keeps (as parseListParams cuts it). */
const MAX_VALUE = 100;
const byLength = [...SEARCH_FILTERS].sort((a, b) => b.prefix.length - a.prefix.length);
// A filter name at the start or after a space, then a colon: "status:", "created  date after :".
const NAMES = new RegExp(`(^|\\s)(${byLength.map((f) => f.prefix.replace(/ /g, "\\s+")).join("|")})\\s*:`, "gi");
const defOf = (name: string): SearchFilterDef => {
  const plain = name.toLowerCase().replace(/\s+/g, " ");
  return SEARCH_FILTERS.find((f) => f.prefix === plain)!;
};

const DAY_WORD = "(\\d{4}-\\d{2}-\\d{2}|today|yesterday)";
const ONE_DAY = new RegExp(`^${DAY_WORD}(?=\\s|$)`, "i");
const TWO_DAYS = new RegExp(`^${DAY_WORD}\\s*(?:\\.\\.|–|-|to\\b)\\s*${DAY_WORD}(?=\\s|$)`, "i");
const NUMBER = /^(#?\s*(?:[a-z]{1,6}[\s#-]*)?\d{1,9})(?=\s|$)/i;

/** A value in double quotes ends at the closing quote; what follows it is ordinary text again. */
function takeValue(raw: string): { value: string; rest: string } {
  const t = raw.trim();
  if (!t.startsWith('"')) return { value: t, rest: "" };
  const end = t.indexOf('"', 1);
  return end < 0 ? { value: t.slice(1).trim(), rest: "" } : { value: t.slice(1, end).trim(), rest: t.slice(end + 1).trim() };
}

/**
 * Reads the field filters out of a search query. `today` is the desk's day (yyyy-mm-dd): "after"
 * runs up to it, and the words today and yesterday stand for it and the day before.
 */
export function parseSearchFilters(query: string, today: string): ParsedSearch {
  const text = query.trim();
  const found = [...text.matchAll(NAMES)].map((m) => ({ def: defOf(m[2]), start: m.index + m[1].length, end: m.index + m[0].length }));
  if (!found.length) return { words: text, cs: {}, created: "", applied: [], errors: [] };

  const words: string[] = [text.slice(0, found[0].start).trim()];
  const cs: ParsedSearch["cs"] = {};
  const errors: string[] = [];
  // The created filters narrow one span between them: its first and last day ("" while open).
  let first = "";
  let last = "";
  let dated = false;
  const narrow = (a: string | null, b: string | null) => {
    dated = true;
    if (a && a > first) first = a;
    if (b && (!last || b < last)) last = b;
  };
  const dayOf = (word: string) => {
    const w = word.toLowerCase();
    if (w === "today") return today;
    if (w === "yesterday") return shiftDay(today, -1);
    return isDay(w) ? w : null;
  };

  found.forEach(({ def, end }, i) => {
    const { value, rest } = takeValue(text.slice(end, found[i + 1]?.start ?? text.length));
    words.push(rest);
    if (!value) {
      errors.push(`"${def.prefix}:" needs a value after it.`);
      return;
    }
    if (def.key === "createdBetween") {
      const m = TWO_DAYS.exec(value);
      const a = m ? dayOf(m[1]) : null;
      const b = m ? dayOf(m[2]) : null;
      if (!m || !a || !b) {
        errors.push(`"${def.prefix}: ${value}" is not two days. Write them as 2026-12-01..2026-12-31.`);
        return;
      }
      narrow(a < b ? a : b, a < b ? b : a);
      words.push(value.slice(m[0].length).trim());
    } else if (def.key === "createdOn" || def.key === "createdAfter" || def.key === "createdBefore") {
      const m = ONE_DAY.exec(value);
      const day = m ? dayOf(m[1]) : null;
      if (!m || !day) {
        errors.push(`"${def.prefix}: ${value}" is not a day. Write it as 2026-12-31.`);
        return;
      }
      if (def.key === "createdOn") narrow(day, day);
      else if (def.key === "createdAfter") {
        // After the last day of year 9999 there is no day to write: that day itself is in the future too.
        const next = shiftDay(day, 1);
        narrow(isDay(next) ? next : day, null);
      }
      else narrow(null, shiftDay(day, -1));
      words.push(value.slice(m[0].length).trim());
    } else if (def.key === "id") {
      const m = NUMBER.exec(value);
      if (!m) {
        errors.push(`"${def.prefix}: ${value}" is not a request number.`);
        return;
      }
      cs.id = m[1];
      words.push(value.slice(m[0].length).trim());
    } else if (isColumn(def.key)) {
      cs[def.key] = value.slice(0, MAX_VALUE);
    }
  });

  let created = "";
  if (dated && !errors.length) {
    // An open side is closed: from the first day we count, up to today.
    created = daysValue(first || CREATED_FROM_DAY, last || today);
    if (!created) errors.push("No day fits the created date filters.");
  }
  const applied = [...COLUMNS.flatMap((k) => (cs[k] ? [`${COLUMN_LABEL[k]}: ${cs[k]}`] : [])), ...(created ? [`Created ${createdWords(created)}`] : [])];
  return { words: words.filter(Boolean).join(" "), cs, created, applied, errors };
}
