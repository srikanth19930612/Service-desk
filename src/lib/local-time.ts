// Date-and-time form fields (<input type="datetime-local">) carry no zone. They are shown and
// read in the service desk's zone (APP_TIME_ZONE), whatever zone the server runs in.
import { DateTime } from "luxon";
import { appTimeZone } from "./time";

/** A value for a datetime-local input, or "" for none. */
export function toLocalInput(d: Date | null | undefined, zone = appTimeZone()) {
  return d ? DateTime.fromJSDate(d, { zone }).toFormat("yyyy-LL-dd'T'HH:mm") : "";
}

/** The instant a datetime-local value means in the zone; an invalid Date when unreadable, so validation rejects it. */
export function fromLocalInput(v: string, zone = appTimeZone()) {
  const d = DateTime.fromISO(v, { zone });
  return d.isValid ? d.toJSDate() : new Date(Number.NaN);
}
