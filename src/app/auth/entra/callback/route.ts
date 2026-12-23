import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { ENTRA_COOKIE, EntraError } from "@/lib/auth/entra";
import { completeEntraSignIn } from "@/lib/auth/entra-flow";
import { entraConfig } from "@/lib/auth/entra-settings";
import { createSession, getCurrentUser } from "@/lib/auth/session";
import { noteDevice } from "@/lib/auth/sign-in";
import { clientIp } from "@/lib/auth/throttle";

/**
 * Phase 162: Microsoft sends the browser back here with a code. Any failure returns to the
 * sign-in page with a fixed code (never Microsoft's own text) and leaves a system audit entry.
 * SEC-21: a link started from My account comes back here too; it links the account signed in
 * in this browser, keeps its session, and returns to My account.
 */
export async function GET(request: Request) {
  const jar = await cookies();
  const cookie = jar.get(ENTRA_COOKIE)?.value;
  // One attempt per cookie, whatever happens next.
  jar.delete({ name: ENTRA_COOKIE, path: "/auth/entra" });
  const ip = clientIp((await headers()).get("x-forwarded-for"));
  const me = await getCurrentUser();

  let done: Awaited<ReturnType<typeof completeEntraSignIn>>;
  try {
    let config = null;
    try {
      config = await entraConfig();
    } catch {
      // A sealed secret that can no longer be opened (SETTINGS_SECRET_KEY changed or missing).
      throw new EntraError("config", "The client secret cannot be opened.");
    }
    done = await completeEntraSignIn(new URL(request.url).searchParams, cookie, config, ip, me?.id ?? null);
  } catch (err) {
    const e = err instanceof EntraError ? err : new EntraError("unavailable", String((err as Error)?.message ?? err));
    await audit({ actorType: "system", action: "login.entra_failed", entityType: "User", ipAddress: ip, changes: { code: e.code, detail: e.message.slice(0, 500) } });
    redirect(me ? `/account?microsoft=${e.code}#microsoft` : `/login?sso=${e.code}`);
  }
  if (done.link) redirect("/account?microsoft=linked#microsoft");
  await createSession(done.id);
  await noteDevice(done.id, ip);
  redirect(done.next ?? (done.userType === "TECHNICIAN" ? "/" : "/portal"));
}
