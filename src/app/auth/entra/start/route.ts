import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ENTRA_COOKIE } from "@/lib/auth/entra";
import { beginEntra, entraCookieOptions } from "@/lib/auth/entra-flow";
import { entraConfig } from "@/lib/auth/entra-settings";
import { safeLocalPath } from "@/lib/safe-redirect";

/**
 * Phase 162: "Sign in with Microsoft" starts here (a plain link, so the CSP's form-action rule
 * never applies to the jump to Microsoft). The state, nonce and PKCE verifier go into a short,
 * sealed cookie that only /auth/entra reads back.
 */
export async function GET(request: Request) {
  let config;
  try {
    config = await entraConfig();
  } catch {
    config = null;
  }
  if (!config) redirect("/login?sso=config");
  const begun = beginEntra(config, { next: safeLocalPath(new URL(request.url).searchParams.get("next")) });
  (await cookies()).set(ENTRA_COOKIE, begun.cookie, entraCookieOptions());
  redirect(begun.url);
}
