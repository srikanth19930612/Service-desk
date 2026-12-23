import type { Instrumentation } from "next";

/** Phase 396: an unexpected error in a page, a form or a route is kept for Setup > System status. */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordError } = await import("@/lib/monitoring/errors");
  // The route's file, never the address asked for: that one can hold ids and searches.
  await recordError({ source: "web", place: context.routePath || "(unknown)", kind: context.routeType }, error);
};

// Runs once when the web server starts: refuse to start with a broken configuration.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertEnvironment } = await import("@/lib/env-check");
  assertEnvironment("web");
  // Phase 422: with a vault key set, a desk installed before the vault gets the vault's role and
  // rights (the seed is run only once). A failure here is logged and never stops the desk.
  try {
    const { ensureVaultRights } = await import("@/lib/vault/rights");
    const added = await ensureVaultRights();
    if (added) console.log(`[vault] added the "Password keeper" role and the vault's rights (${added} rows)`);
  } catch (err) {
    console.error("[vault] could not add the vault's rights:", err instanceof Error ? err.message : err);
  }
}
