// Runs once when the web server starts: refuse to start with a broken configuration.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertEnvironment } = await import("@/lib/env-check");
  assertEnvironment("web");
}
