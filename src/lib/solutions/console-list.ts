// Phase 408: the console's solution list: its views, what its links keep in the address, the
// heading of a chosen topic and the entries of a row's menu. Pure, so it is unit-tested without the
// database.
import type { SortDir } from "@/lib/list-table";
import { NO_TOPIC, topicTrail } from "./topic-nodes";
import type { TopicNode } from "./topics";

export const SOLUTION_VIEWS = {
  published: "Published",
  mine: "My drafts",
  pending: "Pending approval",
  rejected: "Sent back",
  review: "Due for review",
  expired: "Expired",
  all: "All",
  trash: "Trash",
} as const;
export type SolutionView = keyof typeof SOLUTION_VIEWS;

/** The view of the address; Published for anything that is not a view. */
export const solutionViewOf = (raw: unknown): SolutionView => (typeof raw === "string" && Object.hasOwn(SOLUTION_VIEWS, raw) ? (raw as SolutionView) : "published");

/** The rows a page shows when Table settings has no other choice. */
export const SOLUTION_PAGE_SIZE = 25;

/** The name of the tree's branch, and of the heading, for solutions under no topic. */
export const NO_TOPIC_LABEL = "No topic";

export type SolutionListState = {
  view: SolutionView;
  q: string;
  /** A topic id, NO_TOPIC or "". */
  topic: string;
  /** The table layout (`layout=table`); the rows otherwise. */
  table: boolean;
  size: number;
  sort: string | null;
  dir: SortDir;
};

/**
 * The address values every link of the list keeps. The view is always named, as the list's links
 * always named it; the search, topic, layout, rows per page and sort only when they are not at
 * their default.
 */
export function solutionListKeep(s: SolutionListState): Record<string, string> {
  return {
    view: s.view,
    ...(s.q ? { q: s.q } : {}),
    ...(s.topic ? { topic: s.topic } : {}),
    ...(s.table ? { layout: "table" } : {}),
    ...(s.size !== SOLUTION_PAGE_SIZE ? { size: String(s.size) } : {}),
    ...(s.sort ? { sort: s.sort, dir: s.dir } : {}),
  };
}

/** A link of the list: what it keeps, with `patch` on top (null or "" takes a value out). */
export function solutionListHref(s: SolutionListState, patch: Record<string, string | number | null> = {}): string {
  const p = new URLSearchParams(solutionListKeep(s));
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === "") p.delete(k);
    else p.set(k, String(v));
  }
  return `/solutions?${p}`;
}

export type TopicHeading = { title: string; crumbs: { label: string; href: string }[] };

/**
 * The list's heading and breadcrumb. Without a topic (or with an id that is no topic any more) the
 * heading is the view's name and there is no breadcrumb, as before the tree. With one, the heading
 * names the topic before the view, and the breadcrumb leads from "All topics" through the topic's
 * parents to the topic, each a link made by `hrefFor` ("" for all topics).
 */
export function topicHeading(tree: TopicNode[], topic: string, viewLabel: string, hrefFor: (topic: string) => string): TopicHeading {
  const all = { label: "All topics", href: hrefFor("") };
  if (topic === NO_TOPIC) return { title: `${NO_TOPIC_LABEL}: ${viewLabel}`, crumbs: [all, { label: NO_TOPIC_LABEL, href: hrefFor(NO_TOPIC) }] };
  const trail = topic ? topicTrail(tree, topic) : [];
  if (!trail.length) return { title: viewLabel, crumbs: [] };
  return { title: `${trail[trail.length - 1].name}: ${viewLabel}`, crumbs: [all, ...trail.map((t) => ({ label: t.name, href: hrefFor(t.id) }))] };
}

export type SolutionRowMenu = { edit: boolean; forward: boolean; print: boolean; trash: boolean; restore: boolean };

/**
 * What a row's menu offers this person, as the solution's own page does: Edit when they may edit
 * it (canEditSolution, worked out by the caller), Forward for technicians and not in the trash,
 * Print always, and Move to trash or Restore (whichever fits) with the delete permission.
 */
export function solutionRowMenu(who: { technician: boolean; canDelete: boolean }, s: { editable: boolean; isDeleted: boolean }): SolutionRowMenu {
  return {
    edit: s.editable && !s.isDeleted,
    forward: who.technician && !s.isDeleted,
    print: true,
    trash: who.canDelete && !s.isDeleted,
    restore: who.canDelete && s.isDeleted,
  };
}
