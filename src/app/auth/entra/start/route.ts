import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authorizeUrl, ENTRA_COOKIE, ENTRA_COOKIE_MINUTES, pkcePair, randomToken } from "@/lib/auth/entra";
import { entraConfig } from "@/lib/auth/entra-settings";
import { safeLocalPath } from "@/lib/safe-redirect";
import { sealSecret } from "@/lib/secret-box";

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
  const { verifier, challenge } = pkcePair();
  const state = randomToken();
  const nonce = randomToken();
  const next = safeLocalPath(new URL(request.url).searchParams.get("next"));
  const jar = await cookies();
  jar.set(ENTRA_COOKIE, sealSecret(JSON.stringify({ state, nonce, verifier, next, at: Date.now() })), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // Lax: sent when Microsoft sends the browser back here with a top-level GET.
    sameSite: "lax",
    path: "/auth/entra",
    maxAge: ENTRA_COOKIE_MINUTES * 60,
  });
  redirect(authorizeUrl(config, { state, nonce, challenge }));
}
