// Phase 405: the field filters the search understands, as the box offers them under "Narrow down
// your search". Kept apart from the parser (search-filters.ts) so the header, which every page
// loads, takes this list and nothing else. Pure.

export type SearchFilterKey =
  | "id"
  | "status"
  | "requester"
  | "createdAfter"
  | "createdOn"
  | "createdBetween"
  | "createdBefore"
  | "technician"
  | "group"
  | "priority"
  | "category"
  | "site";

export type SearchFilterDef = {
  key: SearchFilterKey;
  /** What the person writes before the colon. */
  prefix: string;
  /** What goes after it, in words. */
  value: string;
  /** Listed under "More...". */
  more?: boolean;
};

/** In the reference's order; the ones after "More..." are the request list's other column searches. */
export const SEARCH_FILTERS: SearchFilterDef[] = [
  { key: "id", prefix: "request id", value: "request id" },
  { key: "status", prefix: "status", value: "status name" },
  { key: "requester", prefix: "requester", value: "requester name" },
  { key: "createdAfter", prefix: "created date after", value: "date" },
  { key: "createdOn", prefix: "created date", value: "date" },
  { key: "createdBetween", prefix: "created date between", value: "date-date" },
  { key: "createdBefore", prefix: "created date before", value: "date", more: true },
  { key: "technician", prefix: "technician", value: "technician name", more: true },
  { key: "group", prefix: "group", value: "group name", more: true },
  { key: "priority", prefix: "priority", value: "priority name", more: true },
  { key: "category", prefix: "category", value: "category name", more: true },
  { key: "site", prefix: "site", value: "site name", more: true },
];

/** What choosing a hint writes into the box. */
export const filterStart = (f: SearchFilterDef) => `${f.prefix}: `;

/** The help text of the search box and the search page, one entry per paragraph. */
export const SEARCH_HELP = [
  "Type words to look in every module you can see, or a reference such as INC-42. Choose a module beside the box to look there only.",
  'A field filter narrows requests: its name, a colon and the value, for example status: open or status: "on hold". A value runs to the next filter, so write plain words first.',
  "Days are written as 2026-12-31, or today and yesterday. Between takes two days: 2026-12-01..2026-12-31.",
];
