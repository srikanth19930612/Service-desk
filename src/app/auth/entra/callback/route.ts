import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { ENTRA_COOKIE, EntraError } from "@/lib/auth/entra";
import { completeEntraSignIn } from "@/lib/auth/entra-flow";
import { entraConfig } from "@/lib/auth/entra-settings";
import { createSession } from "@/lib/auth/session";
import { clientIp } from "@/lib/auth/throttle";

/**
 * Phase 162: Microsoft sends the browser back here with a code. Any failure returns to the
 * sign-in page with a fixed code (never Microsoft's own text) and leaves a system audit entry.
 */
export async function GET(request: Request) {
  const jar = await cookies();
  const cookie = jar.get(ENTRA_COOKIE)?.value;
  // One attempt per cookie, whatever happens next.
  jar.delete({ name: ENTRA_COOKIE, path: "/auth/entra" });
  const ip = clientIp((await headers()).get("x-forwarded-for"));

  let done: Awaited<ReturnType<typeof completeEntraSignIn>>;
  try {
    let config = null;
    try {
      config = await entraConfig();
    } catch {
      // A sealed secret that can no longer be opened (SETTINGS_SECRET_KEY changed or missing).
      throw new EntraError("config", "The client secret cannot be opened.");
    }
    done = await completeEntraSignIn(new URL(request.url).searchParams, cookie, config, ip);
  } catch (err) {
    const e = err instanceof EntraError ? err : new EntraError("unavailable", String((err as Error)?.message ?? err));
    await audit({ actorType: "system", action: "login.entra_failed", entityType: "User", ipAddress: ip, changes: { code: e.code, detail: e.message.slice(0, 500) } });
    redirect(`/login?sso=${e.code}`);
  }
  await createSession(done.id);
  redirect(done.next ?? (done.userType === "TECHNICIAN" ? "/" : "/portal"));
}
