"use server";

// Phase 377: the drill-down pop-up's reading. Pick up and Assign go through the requests list's
// own bulk action (src/app/(console)/requests/actions.ts), which checks each request's rights.
import { requireUser } from "@/lib/auth/session";
import { drillRequests, type Drill } from "@/lib/dashboards/drill";

/** The requests behind a dashboard number, or null for an address that is not the requests list. */
export async function drillAction(href: string): Promise<Drill | null> {
  const user = await requireUser();
  if (typeof href !== "string" || href.length > 4000) return null;
  return drillRequests(user, href);
}
