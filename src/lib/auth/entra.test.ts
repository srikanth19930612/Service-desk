import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { authorizeUrl, ENTRA_FAILURE_TEXT, expectedIssuer, pkcePair, sameText } from "./entra";
import { entraRedirectUri } from "./entra-settings";

const config = { tenant: "11111111-2222-3333-4444-555555555555", clientId: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", secret: "s", redirectUri: "https://desk.example/auth/entra/callback" };

describe("sign in with Microsoft (Phase 162)", () => {
  it("makes a PKCE pair whose challenge is the verifier's SHA-256", () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(pkcePair().verifier).not.toBe(verifier);
  });

  it("asks the tenant's own authorize endpoint for a code, with state, nonce and S256", () => {
    const u = new URL(authorizeUrl(config, { state: "st", nonce: "no", challenge: "ch" }));
    expect(`${u.origin}${u.pathname}`).toBe(`https://login.microsoftonline.com/${config.tenant}/oauth2/v2.0/authorize`);
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      client_id: config.clientId,
      response_type: "code",
      redirect_uri: config.redirectUri,
      scope: "openid profile",
      state: "st",
      nonce: "no",
      code_challenge: "ch",
      code_challenge_method: "S256",
    });
    // The default (query) response mode: form_post would lose the SameSite=Lax state cookie.
    expect(u.searchParams.has("response_mode")).toBe(false);
    expect(expectedIssuer({ tenant: config.tenant.toUpperCase() })).toBe(`https://login.microsoftonline.com/${config.tenant}/v2.0`);
  });

  it("compares in constant time, and builds the redirect URI from APP_URL", () => {
    expect(sameText("abc", "abc")).toBe(true);
    expect(sameText("abc", "abd")).toBe(false);
    expect(sameText("abc", "abcd")).toBe(false);
    expect(entraRedirectUri({ APP_URL: "https://desk.example/" })).toBe("https://desk.example/auth/entra/callback");
    for (const text of Object.values(ENTRA_FAILURE_TEXT)) expect(text).not.toMatch(/AADSTS|undefined/);
  });
});
