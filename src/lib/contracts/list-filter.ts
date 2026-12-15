// Phase 373: the contract list's filters beyond its views, which the Contracts dashboard's links set:
// a site (one of the contract's sites, or "none" for a contract without any), a contract type and a
// vendor ("none": without one). Pure: the list page, the dashboard and the tests share it.
import type { Prisma } from "@/generated/prisma/client";

export type ContractFilter = { site: string; type: string; vendor: string };
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const idOf = (v: unknown) => (typeof v === "string" && (v === "none" || ID.test(v)) ? v : "");

export function contractFilterOf(sp: Record<string, string | string[] | undefined>): ContractFilter {
  return { site: idOf(sp.site), type: idOf(sp.type), vendor: idOf(sp.vendor) };
}

export function contractFilterWhere(f: ContractFilter): Prisma.ContractWhereInput[] {
  const out: Prisma.ContractWhereInput[] = [];
  if (f.site) out.push(f.site === "none" ? { sites: { none: {} } } : { sites: { some: { siteId: f.site } } });
  if (f.type) out.push({ contractTypeId: f.type === "none" ? null : f.type });
  if (f.vendor) out.push({ vendorId: f.vendor === "none" ? null : f.vendor });
  return out;
}

/** The contract list in a view, narrowed by the filters (empty ones left out). */
export function contractListHref(view: string, f: Partial<ContractFilter> = {}, page?: number): string {
  const q = new URLSearchParams({ view });
  for (const k of ["site", "type", "vendor"] as const) if (f[k]) q.set(k, f[k]!);
  if (page && page > 1) q.set("page", String(page));
  return `/contracts?${q.toString()}`;
}
