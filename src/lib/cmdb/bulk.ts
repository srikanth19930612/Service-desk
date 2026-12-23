// Phase 407: the CMDB list's bulk changes (Modify CI type, Modify state) and "Mark as CIs": what a
// form may ask for, and the words for what happened. Pure; the work is in ./service.
import * as z from "zod";
import { PAGE_SIZES } from "@/lib/list-table";

/** The most records one bulk change takes: a whole page of the list at its largest size. */
export const MAX_CI_BULK = Math.max(...PAGE_SIZES);

export const CiBulkSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("type"), ciTypeId: z.string().min(1, { error: "Choose a CI type." }) }),
  z.object({ op: z.literal("state"), stateId: z.string().min(1, { error: "Choose a state." }) }),
]);
export type CiBulkInput = z.infer<typeof CiBulkSchema>;

const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** The ids a form sent, once each; anything that is not an id is dropped. */
export function bulkIds(raw: unknown[]): string[] {
  return [...new Set(raw.filter((v): v is string => typeof v === "string" && ID.test(v)))];
}

export type CiBulkResult = {
  /** CIs changed. */
  done: number;
  /** CIs that already had the type or state. */
  unchanged: number;
  /** Ids outside the person's edit scope, or gone. */
  skipped: number;
};

const cis = (n: number) => (n === 1 ? "1 CI" : `${n} CIs`);

/** "3 CIs now have the state Maintenance. 1 already had it. 2 not changed: you cannot edit them." */
export function ciBulkSummary(op: CiBulkInput["op"], to: string, r: CiBulkResult): string {
  const what = op === "type" ? "CI type" : "state";
  const parts = [r.done ? `${cis(r.done)} now ${r.done === 1 ? "has" : "have"} the ${what} ${to}.` : `No CI changed.`];
  if (r.unchanged) parts.push(`${r.unchanged} already had it.`);
  if (r.skipped) parts.push(`${r.skipped} not changed: you cannot edit ${r.skipped === 1 ? "it" : "them"}.`);
  return parts.join(" ");
}

export type MarkResult = {
  /** Assets that got a CI. */
  added: number;
  /** Assets that already had one. */
  already: number;
  /** Ids outside the person's edit scope, or gone. */
  skipped: number;
  /** Assets that could not get one, with the reason. */
  failed: { tag: string; reason: string }[];
};

/** "4 added to the CMDB. 1 already in the CMDB. 2 not added: you cannot edit them." */
export function markSummary(r: MarkResult): string {
  const parts = [`${r.added} added to the CMDB.`];
  if (r.already) parts.push(`${r.already} already in the CMDB.`);
  if (r.skipped) parts.push(`${r.skipped} not added: you cannot edit ${r.skipped === 1 ? "it" : "them"}.`);
  return parts.join(" ");
}

/** One line per asset that failed, five at most, then how many more. */
export function markNotes(r: MarkResult): string[] {
  const notes = r.failed.slice(0, 5).map((f) => `${f.tag}: ${f.reason}`);
  if (r.failed.length > 5) notes.push(`${r.failed.length - 5} more could not be added.`);
  return notes;
}

export type CiChange = { id: string; name: string; type: string; line: string };

/**
 * What an owner is told about a batch: one mail for all their CIs it changed. One CI reads as a
 * single save does; several are listed, one line each, with a link to the list.
 */
export function ownerNotice(changes: CiChange[], actorName: string, base: string) {
  const [first] = changes;
  const one = changes.length === 1;
  return {
    entityId: first.id,
    values: {
      "ci.name": one ? first.name : `${first.name} and ${changes.length - 1} more`,
      "ci.type": one ? first.type : "CIs",
      "ci.changes": one ? first.line : changes.map((c) => `${c.name}: ${c.line}`).join("\n"),
      "actor.name": actorName,
    },
    link: one ? { label: "Open the CI", url: `${base}/cmdb/${first.id}` } : { label: "Open the CMDB", url: `${base}/cmdb` },
  };
}
