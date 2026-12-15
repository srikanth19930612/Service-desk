// Phase 373: the CMDB list's address, as the CMDB dashboard's links build it: a CI type, a state
// (an id, or "active" / "eol" for every state of that type) and a site ("none": without one).
import type { Prisma } from "@/generated/prisma/client";

export type CiFilter = { type: string; state: string; site: string };
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export function ciSiteOf(v: unknown): string {
  return typeof v === "string" && (v === "none" || ID.test(v)) ? v : "";
}

/** The CIs of the type, state and site (each "" for any), as the CMDB list filters them. */
export function ciFilterWhere(f: CiFilter): Prisma.CiWhereInput[] {
  const out: Prisma.CiWhereInput[] = [];
  if (f.type) out.push({ ciTypeId: f.type });
  if (f.state) out.push(f.state === "active" ? { state: { type: "ACTIVE" } } : f.state === "eol" ? { state: { type: "END_OF_LIFE" } } : { stateId: f.state });
  if (f.site) out.push({ siteId: f.site === "none" ? null : f.site });
  return out;
}

export function cmdbListHref(f: Partial<CiFilter>): string {
  const q = new URLSearchParams();
  for (const k of ["type", "state", "site"] as const) if (f[k]) q.set(k, f[k]!);
  const s = q.toString();
  return s ? `/cmdb?${s}` : "/cmdb";
}
