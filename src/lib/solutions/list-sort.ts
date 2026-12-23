// Phase 408: the columns the console's solution list can be sorted by (Table settings). The search
// is raw SQL, so a sort key never reaches the database as text: it only picks one of the fixed
// expressions below. Pure, so the mapping is unit-tested without the database.
import type { SortColumn, SortDir } from "@/lib/list-table";

/** The sort choices Table settings offers, by their key in the address. */
export const SOLUTION_SORTS = {
  number: { label: "Solution ID", field: "number" },
  title: { label: "Title", field: "title" },
  topic: { label: "Topic", field: "topic.name", nullable: true },
  status: { label: "Status", field: "status" },
  author: { label: "Author", field: "author.name", nullable: true },
  views: { label: "Views", field: "views" },
  helpful: { label: "Helpful", field: "helpfulCount" },
  reviewAt: { label: "Review date", field: "reviewAt", nullable: true },
  createdAt: { label: "Created", field: "createdAt" },
  updatedAt: { label: "Updated", field: "updatedAt" },
} satisfies Record<string, SortColumn>;

export type SolutionSortKey = keyof typeof SOLUTION_SORTS;
export type SolutionSort = { key: SolutionSortKey; dir: SortDir };

export const isSolutionSort = (v: unknown): v is SolutionSortKey => typeof v === "string" && Object.hasOwn(SOLUTION_SORTS, v);

/** What each key sorts on, over the search's "Solution" s. Fixed text: nothing from a request is ever put in here. */
const SQL: Record<SolutionSortKey, string> = {
  number: "s.number",
  title: "lower(s.title)",
  topic: `(SELECT lower(t.name) FROM "SolutionTopic" t WHERE t.id = s."topicId")`,
  status: "s.status",
  author: `(SELECT lower(u.name) FROM "User" u WHERE u.id = s."authorId")`,
  views: "s.views",
  helpful: `s."helpfulCount"`,
  reviewAt: `s."reviewAt"`,
  createdAt: `s."createdAt"`,
  updatedAt: `s."updatedAt"`,
};

/**
 * The ORDER BY of a chosen column, or null for a key the list does not offer. Empty values come
 * last whichever way; rows that tie follow by number, newest first, so a row keeps its place from
 * page to page (as orderFor() does for the other lists).
 */
export function solutionOrderSql(key: unknown, dir: unknown): string | null {
  if (!isSolutionSort(key)) return null;
  const way = dir === "asc" ? "ASC" : "DESC";
  if (key === "number") return `s.number ${way}`;
  return `${SQL[key]} ${way}${"nullable" in SOLUTION_SORTS[key] ? " NULLS LAST" : ""}, s.number DESC`;
}
