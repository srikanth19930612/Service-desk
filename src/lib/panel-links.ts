// Phase 437: the records Home and the dashboards open at the side of the page instead of on a page of
// their own. Pure: the links' addresses, read the same way in the browser and on the server.
import { taskOf } from "@/lib/dashboards/task-views";

export type RecordLink =
  | { kind: "request"; number: number }
  | { kind: "task"; task: "request" | "work" | "project"; id: string }
  | { kind: "activity" | "reminder" | "announcement"; id: string };

export const RECORD_NOUN: Record<RecordLink["kind"], string> = { request: "request", task: "task", activity: "task", reminder: "reminder", announcement: "announcement" };

/** Whether a link opens a list the pop-up reads: requests (Phase 377), problems, changes or releases (Phase 389). */
export function isDrillList(href: string) {
  return ["/requests", "/problems", "/changes", "/releases"].some((p) => href === p || href.startsWith(`${p}?`));
}

/** The record at exactly this address (no tab, no edit form); null for any other address. */
export function recordLink(href: string): RecordLink | null {
  const r = /^\/requests\/([1-9]\d{0,8})$/.exec(href);
  if (r) return { kind: "request", number: Number(r[1]) };
  const o = /^\/(reminders|announcements)\/([A-Za-z0-9_-]{1,64})$/.exec(href);
  if (o && o[2] !== "new") return { kind: o[1] === "reminders" ? "reminder" : "announcement", id: o[2] };
  const t = taskOf(href);
  if (!t) return null;
  return t.kind === "activity" ? { kind: "activity", id: t.id } : { kind: "task", task: t.kind, id: t.id };
}
