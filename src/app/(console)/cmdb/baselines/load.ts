import type { CurrentUser } from "@/lib/auth/session";
import { baselineConfigWhereFor } from "@/lib/cmdb/baselines";
import { db } from "@/lib/db";

/** A version number from the URL: digits only, or null. */
export function parseVersion(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

/**
 * The configuration (if the person may see it) with every baseline's version and name, and
 * the one baseline asked for, which must belong to it.
 */
export async function loadBaseline(user: CurrentUser, configId: string, rawVersion: unknown) {
  const where = baselineConfigWhereFor(user);
  const version = parseVersion(rawVersion);
  if (!where || !version) return null;
  const config = await db.baselineConfiguration.findFirst({
    where: { AND: [where, { id: configId }] },
    select: { id: true, name: true, baselines: { orderBy: { version: "desc" }, select: { id: true, version: true, name: true, description: true, createdAt: true, createdBy: { select: { name: true } } } } },
  });
  const baseline = config?.baselines.find((b) => b.version === version);
  return config && baseline ? { config, baseline } : null;
}
