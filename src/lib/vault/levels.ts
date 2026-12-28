// Phase 512: the two levels of a person's own access to Passwords. Pure: the access form in the
// browser and the signed-in person's rights (lib/auth/user-context.ts) read this file too.

export type VaultAction = "view" | "reveal" | "edit";
export type AccessLevel = "USE" | "CHANGE";

export const LEVELS: Record<AccessLevel, string> = {
  USE: "See and copy",
  CHANGE: "See, copy and change",
};
export const LEVEL_HINTS: Record<AccessLevel, string> = {
  USE: "Opens and copies passwords. Changes nothing.",
  CHANGE: "Also adds hardware and applications, changes passwords and uploads the Excel format.",
};
export const LEVEL_ACTIONS: Record<AccessLevel, readonly VaultAction[]> = {
  USE: ["view", "reveal"],
  CHANGE: ["view", "reveal", "edit"],
};

/** A person's own access, as their sign-in carries it. */
export type OwnAccess = { level: AccessLevel; allSites: boolean; customerIds: string[]; siteIds: string[] };

/** The rights an access gives, marked as such: they reach the sites of the access, not the person's own site. */
export const accessGrants = (a: OwnAccess | null | undefined) =>
  a ? LEVEL_ACTIONS[a.level].map((action) => ({ module: "passwords", action, scope: a.allSites ? ("ALL" as const) : ("SITE" as const), by: "access" as const })) : [];
