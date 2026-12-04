// Phase 162: the "Sign in with Microsoft" settings (Setup > Sign in with Microsoft).
import * as z from "zod";
import { audit } from "@/lib/audit";
import { canSealSecrets, openSecret, sealSecret } from "@/lib/secret-box";
import { forgetGraphTokens } from "@/lib/mail/graph";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { forgetEntraKeys, GUID, type EntraConfig } from "./entra";

type Stored = SettingValue<"entraSignIn">;

/** The address Microsoft sends people back to; it is registered in Entra as the redirect URI. */
export function entraRedirectUri(env: Record<string, string | undefined> = process.env) {
  return `${(env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "")}/auth/entra/callback`;
}

/** What the Setup page shows: never the secret, only whether one is kept. */
export async function entraView() {
  const s = await getSetting("entraSignIn");
  return { enabled: s.enabled, tenant: s.tenant, clientId: s.clientId, hasSecret: Boolean(s.secret), createUsers: s.createUsers, passwordSignIn: s.passwordSignIn, redirectUri: entraRedirectUri(), canSeal: canSealSecrets() };
}

/** Whether the login page offers "Sign in with Microsoft". */
export async function entraOffered() {
  const s = await getSetting("entraSignIn");
  return s.enabled && GUID.test(s.tenant) && GUID.test(s.clientId) && Boolean(s.secret);
}

/**
 * The settings to sign in with, the secret opened; null when sign-in with Microsoft is off. The
 * user sync (Phase 163) uses the same app even while sign-in is off: `evenWhenOff`.
 */
export async function entraConfig(options: { evenWhenOff?: boolean } = {}): Promise<(EntraConfig & { createUsers: boolean }) | null> {
  const s = await getSetting("entraSignIn");
  if ((!s.enabled && !options.evenWhenOff) || !GUID.test(s.tenant) || !GUID.test(s.clientId) || !s.secret) return null;
  return { tenant: s.tenant.toLowerCase(), clientId: s.clientId.toLowerCase(), secret: openSecret(s.secret), redirectUri: entraRedirectUri(), createUsers: s.createUsers };
}

const guid = (what: string) => z.string().trim().toLowerCase().regex(GUID, `Enter the ${what} as Entra shows it (a GUID such as 00000000-0000-0000-0000-000000000000).`);
const Form = z.object({
  enabled: z.boolean(),
  tenant: z.union([z.literal(""), guid("directory (tenant) ID")]),
  clientId: z.union([z.literal(""), guid("application (client) ID")]),
  secret: z.string().max(500),
  createUsers: z.boolean(),
  passwordSignIn: z.enum(["everyone", "admins"]),
});
export type EntraForm = z.input<typeof Form>;

export class EntraSettingsError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export async function saveEntraSignIn(input: EntraForm, actorId: string) {
  const parsed = Form.safeParse(input);
  if (!parsed.success) throw new EntraSettingsError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const f = parsed.data;
  const before = await getSetting("entraSignIn");
  // A kept secret goes only to the application it was made for.
  const sameApp = before.tenant === f.tenant && before.clientId === f.clientId;
  let secret: string | null = sameApp ? before.secret : null;
  if (f.secret.trim()) {
    if (!canSealSecrets()) throw new EntraSettingsError("Set SETTINGS_SECRET_KEY in the server configuration first: the client secret is kept sealed with it.", { secret: ["The server cannot keep secrets yet."] });
    secret = sealSecret(f.secret.trim());
  }
  if (f.enabled) {
    const missing: Record<string, string[]> = {};
    if (!f.tenant) missing.tenant = ["Required to turn sign-in with Microsoft on."];
    if (!f.clientId) missing.clientId = ["Required to turn sign-in with Microsoft on."];
    if (!secret) missing.secret = [sameApp ? "Required to turn sign-in with Microsoft on." : "Enter the client secret again: the tenant or application changed."];
    if (Object.keys(missing).length) throw new EntraSettingsError("Fill in the tenant, the application and its secret first.", missing);
  }
  const next: Stored = { enabled: f.enabled, tenant: f.tenant, clientId: f.clientId, secret, createUsers: f.createUsers, passwordSignIn: f.passwordSignIn };
  await saveSetting("entraSignIn", next);
  forgetEntraKeys();
  // The user sync signs in as this app: a token kept from before the save is not reused.
  forgetGraphTokens();
  await audit({
    actorId,
    action: "update",
    entityType: "Setting.entraSignIn",
    changes: { enabled: f.enabled, tenant: f.tenant, clientId: f.clientId, secret: f.secret.trim() ? "changed" : secret ? "kept" : "none", createUsers: f.createUsers, passwordSignIn: f.passwordSignIn },
  });
}
