// Catalogue of permission modules and actions. Roles grant (module, action, scope) triples.
// Keep keys stable: they are stored in RolePermission rows.

export const MODULES = {
  requests: ["view", "create", "edit", "delete", "assign", "close", "approve"],
  problems: ["view", "create", "edit", "delete", "assign", "close"],
  changes: ["view", "create", "edit", "delete", "assign", "close", "approve"],
  releases: ["view", "create", "edit", "delete", "assign", "close"],
  solutions: ["view", "create", "edit", "delete", "approve"],
  assets: ["view", "create", "edit", "delete"],
  reports: ["view", "create", "edit", "delete"],
  contracts: ["view", "create", "edit", "delete"],
  purchases: ["view", "create", "edit", "delete", "approve"],
  projects: ["view", "create", "edit", "delete"],
  maintenance: ["view", "edit"],
  // Phase 422: the password vault. "view" lists the logins (never a password), "reveal" shows and
  // copies passwords, "edit" adds and changes them. Each open also needs the vault unlocked.
  passwords: ["view", "reveal", "edit"],
  "admin.organization": ["manage"],
  "admin.users": ["manage"],
  "admin.helpdesk": ["manage"],
  "admin.automation": ["manage"],
  "admin.templates": ["manage"],
  "admin.portal": ["manage"],
  "admin.data": ["manage"],
  "admin.assets": ["manage"],
} as const satisfies Record<string, readonly string[]>;

export type ModuleKey = keyof typeof MODULES;
export type ActionKey<M extends ModuleKey> = (typeof MODULES)[M][number];
export type Scope = "ALL" | "SITE" | "GROUP" | "OWN";

export const ALL_PERMISSIONS = Object.entries(MODULES).flatMap(([module, actions]) =>
  actions.map((action) => ({ module, action })),
);

/**
 * Setup (the "admin." rights) is about the whole desk: customers, people, mail, keys, exports. No page
 * in it shows only a site's or a group's part, so a right on it counts at the scope "All" alone.
 */
export const isSetupRight = (module: string) => module.startsWith("admin.");

/** Phase 506: whether any of these rights opens a part of Setup. Below "All" none does (scopeFor), so no gear leads there. */
export const opensSetup = (grants: readonly { module: string; scope: string }[]) => grants.some((g) => isSetupRight(g.module) && g.scope === "ALL");

/** Phase 422: the role that opens the password vault. */
export const PASSWORD_KEEPER_ROLE = "Password keeper";

/** Phase 364: the role a requester holds to raise changes in the portal. */
export const CHANGE_REQUESTER_ROLE = "Change requester";

/** System roles created by the seed. Their permission sets are defined here. */
export const SYSTEM_ROLES: {
  name: string;
  description: string;
  grants: { module: string; action: string; scope: Scope }[];
}[] = [
  {
    name: "Administrator",
    description: "Full access to every module and all admin settings.",
    grants: ALL_PERMISSIONS.map((p) => ({ ...p, scope: "ALL" })),
  },
  {
    name: "Site Administrator",
    description: "Works everything at the sites they are assigned to. No access to Setup.",
    // Not the password vault: that right is given on purpose, with the "Password keeper" role.
    // Not Setup either (Phase 502): it had these rights at its sites, which opened Setup for every customer.
    grants: ALL_PERMISSIONS.filter((p) => p.module !== "passwords" && !isSetupRight(p.module)).map((p) => ({ ...p, scope: "SITE" })),
  },
  {
    name: "Technician",
    description: "Works requests assigned to their groups; reads the knowledge base.",
    grants: [
      ...MODULES.requests
        .filter((a) => a !== "delete")
        .map((action) => ({ module: "requests", action, scope: "GROUP" as Scope })),
      // Problems, changes and releases: see everything, work on their groups' records
      // (and records they hold a role on) end to end, including assigning and closing.
      ...(["problems", "changes", "releases"] as const).flatMap((module) => [
        { module, action: "view", scope: "ALL" as Scope },
        { module, action: "create", scope: "ALL" as Scope },
        ...(["edit", "assign", "close"] as const).map((action) => ({ module, action, scope: "GROUP" as Scope })),
      ]),
      { module: "solutions", action: "view", scope: "ALL" },
      { module: "solutions", action: "create", scope: "ALL" },
      // Technicians deploy and track hardware and software; deleting stays with admins.
      { module: "assets", action: "view", scope: "ALL" },
      { module: "assets", action: "create", scope: "ALL" },
      { module: "assets", action: "edit", scope: "ALL" },
      // Reports never widen access: every dataset is scoped by its own module.
      { module: "reports", action: "view", scope: "ALL" },
      { module: "reports", action: "create", scope: "ALL" },
      // Operations: read contracts and maintenance plans, raise purchase orders (not approve
      // them), and work on projects they are members of.
      { module: "contracts", action: "view", scope: "ALL" },
      { module: "purchases", action: "view", scope: "ALL" },
      { module: "purchases", action: "create", scope: "ALL" },
      { module: "projects", action: "view", scope: "ALL" },
      { module: "projects", action: "create", scope: "ALL" },
      { module: "projects", action: "edit", scope: "OWN" },
      { module: "maintenance", action: "view", scope: "ALL" },
    ],
  },
  {
    // Phase 422: held beside a technician's other roles by the people who need customers' passwords.
    name: PASSWORD_KEEPER_ROLE,
    description: "Sees, shows and changes the passwords kept for customers' systems. Give it only to the people who need them.",
    grants: (["view", "reveal", "edit"] as const).map((action) => ({ module: "passwords", action, scope: "ALL" as Scope })),
  },
  {
    name: "Requester",
    description: "Self-service portal access: raise and follow their own requests.",
    grants: [
      { module: "requests", action: "view", scope: "OWN" },
      { module: "requests", action: "create", scope: "OWN" },
      { module: "solutions", action: "view", scope: "ALL" },
    ],
  },
  {
    // Phase 364: held by a requester beside the Requester role, ticked on their own form in
    // Setup > Users. It grants one thing and nothing in the console (see lib/portal-changes.ts).
    name: CHANGE_REQUESTER_ROLE,
    description: "For requesters: raise changes in the self-service portal and follow the ones they raised.",
    grants: [{ module: "changes", action: "create", scope: "OWN" }],
  },
];

/** `by`: given by a person's own access to Passwords (Phase 512), not by a role. */
export type Grant = { module: string; action: string; scope: Scope; by?: "access" };

const SCOPE_RANK: Record<Scope, number> = { OWN: 0, GROUP: 1, SITE: 2, ALL: 3 };

/**
 * Returns the widest scope granted for (module, action), or null when not granted. Phase 502: a right
 * on Setup below "All" is not granted at all; before, any scope opened Setup as a whole.
 */
export function scopeFor(grants: Grant[], module: string, action: string): Scope | null {
  let best: Scope | null = null;
  for (const g of grants) {
    if (g.module !== module || g.action !== action) continue;
    if (isSetupRight(module) && g.scope !== "ALL") continue;
    if (!best || SCOPE_RANK[g.scope] > SCOPE_RANK[best]) best = g.scope;
  }
  return best;
}
