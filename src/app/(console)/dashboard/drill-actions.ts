"use server";

// Phase 377: the drill-down pop-up's reading. Pick up and Assign go through the requests list's
// own bulk action (src/app/(console)/requests/actions.ts), which checks each request's rights.
// Phase 389: problems, changes and releases too, each through its own list's bulk action.
import { requireUser } from "@/lib/auth/session";
import { drillRecords, type Drill } from "@/lib/dashboards/drill";
import type { FormState } from "@/lib/form";
import { bulkChangeAction } from "../changes/actions";
import { bulkProblemAction } from "../problems/actions";
import { bulkReleaseAction } from "../releases/actions";
import { bulkAction } from "../requests/actions";

/** The records behind a dashboard number, or null for an address the pop-up does not read. */
export async function drillAction(href: string): Promise<Drill | null> {
  const user = await requireUser();
  if (typeof href !== "string" || href.length > 4000) return null;
  return drillRecords(user, href);
}

const BULK = { requests: bulkAction, problems: bulkProblemAction, changes: bulkChangeAction, releases: bulkReleaseAction } as const;

/**
 * Pick up or Assign from the pop-up, through the list's own bulk action. Phase 437: also Close, for
 * requests, from the Activities dashboard (the bulk action checks its own right for it).
 */
export async function drillBulkAction(module: string, formData: FormData): Promise<FormState> {
  const op = String(formData.get("op") ?? "");
  const known = op === "pickup" || op === "assign" || (op === "close" && module === "requests");
  if (!Object.hasOwn(BULK, module) || !known) return { error: "Choose an action." };
  return BULK[module as keyof typeof BULK](undefined, formData);
}
