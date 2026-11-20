// The request page's quick changes: the properties panel, Assign, and the action bar's Close and
// Cancel all save through one action; this turns what they posted into the request's patch.
import { CHANGED_ONLY, changedNames } from "@/lib/changed-fields";

/** The properties the panel and Assign change in place. */
export const SPOT_FIELDS = ["statusId", "priorityId", "groupId", "technicianId"] as const;
/** What Close sends along with the status. */
const CLOSING_FIELDS = ["closureCodeId", "closureComments", "resolution"] as const;

type Raw = Record<string, FormDataEntryValue | FormDataEntryValue[] | undefined>;

/**
 * The fields to change. A cleared priority, group or technician is null. Close and Cancel send only
 * what they set; an empty closure field or status is left alone. Phase 272: a form that names its
 * changed fields (the panel, Assign) changes only those properties, so values a page drew before
 * someone else changed the request are not put back.
 */
export function quickPatch(raw: Raw): Record<string, string | null> {
  const patch: Record<string, string | null> = {};
  for (const k of [...SPOT_FIELDS, ...CLOSING_FIELDS]) {
    if (k in raw) patch[k] = String(raw[k] ?? "") || null;
  }
  for (const k of CLOSING_FIELDS) if (patch[k] === null) delete patch[k];
  if (patch.statusId === null) delete patch.statusId;
  if (CHANGED_ONLY in raw) {
    const changed = changedNames(raw);
    for (const k of SPOT_FIELDS) if (!changed.has(k)) delete patch[k];
  }
  return patch;
}
