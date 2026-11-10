// "Setup rights": a role that may manage any part of Setup (a module "admin.*" with "manage").
// One test for every place that treats administrators differently: passwords kept for them
// alongside Microsoft sign-in (Phase 162), never turned off by an Entra sync (Phase 163), and
// two-factor sign-in required of them (Phase 164).
export type Grant = { module: string; action: string };

export const isSetupGrant = (g: Grant) => g.module.startsWith("admin.") && g.action === "manage";

export const hasSetupRights = (grants: readonly Grant[]) => grants.some(isSetupGrant);
