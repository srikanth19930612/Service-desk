// Phase 405: the prefixes request references carry ("INC-", "SR-"), for the list's search box:
// with them it reads "inc 42" as the number 42, as the global search does. The list page and the
// export both hand them to buildListWhere, so a search exports the rows it shows.
import { getSetting } from "@/lib/settings";

export async function requestRefPrefixes(): Promise<string[]> {
  const s = await getSetting("requests");
  return [s.incidentPrefix, s.servicePrefix];
}
