// Phase 512: who may add a site from Passwords. A site is used by the whole desk (contracts, visits, due times),
// so it takes the same right as Setup > Sites; and it must be one they can then add passwords at.
import "server-only";
import { redirect } from "next/navigation";
import type { CurrentUser } from "@/lib/auth/user-context";
import { scopeFor } from "@/lib/permissions";
import { requireVault } from "@/lib/vault/session";

/** `siteIds`: the sites someone's right to change passwords is limited to; null when it reaches all. */
export const mayAddSite = (user: Pick<CurrentUser, "grants">, siteIds: readonly string[] | null) => siteIds === null && scopeFor(user.grants, "admin.organization", "manage") === "ALL";

export async function requireNewSite(): Promise<CurrentUser> {
  const { user, siteIds } = await requireVault("edit");
  if (!mayAddSite(user, siteIds)) redirect("/forbidden");
  return user;
}
