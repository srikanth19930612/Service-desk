// Date-and-time form fields (<input type="datetime-local">) carry no zone. They are shown and
// read in the viewer's zone: the person's own (My account) when they chose one, else the service
// desk's (APP_TIME_ZONE), whatever zone the server runs in. Server actions pass the zone.
import { DateTime } from "luxon";
import { viewerTimeZone } from "./time";

/** A value for a datetime-local input, or "" for none. */
export function toLocalInput(d: Date | null | undefined, zone = viewerTimeZone()) {
  return d ? DateTime.fromJSDate(d, { zone }).toFormat("yyyy-LL-dd'T'HH:mm") : "";
}

/** The instant a datetime-local value means in the zone; an invalid Date when unreadable, so validation rejects it. */
export function fromLocalInput(v: string, zone = viewerTimeZone()) {
  const d = DateTime.fromISO(v, { zone });
  return d.isValid ? d.toJSDate() : new Date(Number.NaN);
}
