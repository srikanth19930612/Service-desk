/** Display reference, e.g. INC-42 or SR-43 (numbers are shared between both kinds). */
import { recordNumber } from "@/lib/record-number";
export function formatRef(
  request: { kind: "INCIDENT" | "SERVICE_REQUEST"; number: number },
  prefixes: { incidentPrefix: string; servicePrefix: string },
) {
  return `${request.kind === "INCIDENT" ? prefixes.incidentPrefix : prefixes.servicePrefix}${request.number}`;
}

/** Finds a request number in a subject such as "Re: [INC-42] Printer". */
export function numberFromSubject(subject: string, prefixes: { incidentPrefix: string; servicePrefix: string }) {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\[(?:${esc(prefixes.incidentPrefix)}|${esc(prefixes.servicePrefix)})(\\d+)\\]`, "i");
  const m = subject.match(pattern);
  // A number too long to be one of ours is treated as no reference (a new request).
  return m ? recordNumber(m[1]) : null;
}
