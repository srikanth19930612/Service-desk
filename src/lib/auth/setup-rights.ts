// "Setup rights": a role that may manage any part of Setup (a module "admin.*" with "manage").
// One test for every place that treats administrators differently: passwords kept for them
// alongside Microsoft sign-in (Phase 162), never turned off by an Entra sync (Phase 163), and
// two-factor sign-in required of them (Phase 164). Phase 502: at the scope "All" only, as a right on
// Setup below it opens nothing (scopeFor in lib/permissions); without a scope it is read as All.
export type Grant = { module: string; action: string; scope?: string };

export const isSetupGrant = (g: Grant) => g.module.startsWith("admin.") && g.action === "manage" && (g.scope ?? "ALL") === "ALL";

export const hasSetupRights = (grants: readonly Grant[]) => grants.some(isSetupGrant);
