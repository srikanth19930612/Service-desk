// Configuration checks run when the web server and the worker start, so a bad setting stops
// the process with a clear message instead of failing on the first request or email.
import { badSetupAddresses } from "@/lib/auth/setup-address";
import { validMinKeepDays } from "@/lib/backups/schedule";
import { validRateLimit } from "@/lib/net/rate-limit";
import { secretKey } from "@/lib/secret-box";
import { previousVaultKey, vaultKey } from "@/lib/vault/box";

export type EnvReport = { errors: string[]; warnings: string[] };

/** Names that only ever reach this machine, where a certificate is not needed. */
export const isLocalHost = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".localhost");

const validZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** Pure: checks the given environment (process.env by default). */
export function checkEnvironment(env: Record<string, string | undefined> = process.env): EnvReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const production = env.NODE_ENV === "production";

  if (!env.DATABASE_URL) errors.push("DATABASE_URL is not set.");
  // SEC-34: the names PostgreSQL superusers have in this project's compose files and by default.
  else if (production && /^postgres(ql)?:\/\/(servicedesk|postgres)[:@]/.test(env.DATABASE_URL)) {
    warnings.push("DATABASE_URL signs in as the database superuser. Use a role of the app's own (docs/DEPLOYMENT.md, section 3).");
  }

  if (!env.APP_URL) {
    (production ? errors : warnings).push("APP_URL is not set; links in emails will point at http://localhost:3000.");
  } else {
    let url: URL | null = null;
    try {
      url = new URL(env.APP_URL);
    } catch {
      errors.push(`APP_URL is not a valid URL: "${env.APP_URL}".`);
    }
    if (url && !/^https?:$/.test(url.protocol)) errors.push("APP_URL must start with http:// or https://.");
    // Phase 165 (SEC-06): production is served over https only, except on this machine.
    if (url && production && url.protocol !== "https:" && !isLocalHost(url.hostname)) {
      errors.push("APP_URL must start with https:// in production: passwords would cross the network in clear text, and sign-in cookies are only sent over https.");
    }
  }

  for (const key of ["APP_TIME_ZONE", "TZ"] as const) {
    if (env[key] && !validZone(env[key]!)) errors.push(`${key} is not a known time zone: "${env[key]}". Use a name such as Asia/Kolkata.`);
  }
  if (env.APP_TIME_ZONE && env.TZ && env.APP_TIME_ZONE !== env.TZ) {
    warnings.push(`APP_TIME_ZONE (${env.APP_TIME_ZONE}) and TZ (${env.TZ}) differ; form dates are read in TZ. Set both to the same zone.`);
  }
  if (!env.APP_TIME_ZONE && !env.TZ) warnings.push("Neither APP_TIME_ZONE nor TZ is set; using Asia/Kolkata.");

  if (env.TRUSTED_PROXY_COUNT !== undefined && env.TRUSTED_PROXY_COUNT !== "" && !/^\d+$/.test(env.TRUSTED_PROXY_COUNT)) {
    errors.push("TRUSTED_PROXY_COUNT must be a whole number (the reverse proxies in front of the app, usually 1).");
  }
  // SEC-37: a mistyped limit must stop the start, not quietly lift the limit or lock everyone out.
  const bad = badSetupAddresses(env);
  if (bad.length) errors.push(`SETUP_ALLOWED_ADDRESSES has entries that are not an address or a range: ${bad.join(", ")}. Use for example "203.0.113.7, 198.51.100.0/24".`);
  if (env.SETUP_ALLOWED_ADDRESSES?.trim() && env.TRUSTED_PROXY_COUNT?.trim() === "0") {
    errors.push("SETUP_ALLOWED_ADDRESSES needs TRUSTED_PROXY_COUNT to be the proxies in front of the app (usually 1): without one the app does not know visitors' addresses and refuses Setup to everyone.");
  }
  if (env.RATE_LIMIT_PER_MINUTE?.trim() && !validRateLimit(env.RATE_LIMIT_PER_MINUTE)) errors.push("RATE_LIMIT_PER_MINUTE must be a whole number (0 for no limit).");
  if (env.BACKUP_MIN_KEEP_DAYS?.trim() && !validMinKeepDays(env.BACKUP_MIN_KEEP_DAYS)) errors.push("BACKUP_MIN_KEEP_DAYS must be a whole number from 1 to 3650.");
  if (env.SMTP_HOST && !env.SMTP_FROM) warnings.push("SMTP_HOST is set but SMTP_FROM is not; emails will use the default sender.");
  if (!env.SMTP_HOST) {
    warnings.push(
      production
        ? "SMTP_HOST is not set; unless an outgoing server is set in Setup > Mail server settings, emails wait in the queue unsent."
        : "SMTP_HOST is not set; emails are logged, not sent.",
    );
  }
  if (env.IMAP_HOST && (!env.IMAP_USER || !env.IMAP_PASSWORD)) errors.push("IMAP_HOST is set but IMAP_USER or IMAP_PASSWORD is missing.");
  // Seals the mail server passwords saved in Setup: without it they cannot be saved; a wrong one is a mistake to stop on.
  // Phase 165 (SEC-07): production needs it, for mail and Microsoft secrets and two-factor sign-in.
  try {
    if (!secretKey(env.SETTINGS_SECRET_KEY)) {
      (production ? errors : warnings).push(
        "SETTINGS_SECRET_KEY is not set; mail server passwords, Microsoft secrets and two-factor sign-in cannot be kept. Generate 32 random bytes as base64 and keep a copy with the backups.",
      );
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  // Phase 422: the password vault has a key of its own. Without one the vault stays off and says so
  // on its own page (the rest of the desk runs); a malformed one, or the settings key used a second
  // time, is a mistake to stop on.
  try {
    vaultKey(env.VAULT_KEY ?? "", env.SETTINGS_SECRET_KEY ?? "");
    // Phase 431: the key before a change of key. It may stand only beside VAULT_KEY, and differ from it.
    previousVaultKey(env.VAULT_KEY_PREVIOUS ?? "", env.VAULT_KEY ?? "", env.SETTINGS_SECRET_KEY ?? "");
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  if (production && env.SEED_ADMIN_PASSWORD) {
    warnings.push("SEED_ADMIN_PASSWORD is still set. Once the first administrator has signed in, remove it from the server configuration.");
  }
  return { errors, warnings };
}

/** Logs warnings and throws on errors. `who` names the process in the messages. */
export function assertEnvironment(who: string, env: Record<string, string | undefined> = process.env) {
  const { errors, warnings } = checkEnvironment(env);
  for (const w of warnings) console.warn(`[${who}] config warning: ${w}`);
  if (errors.length) throw new Error(`[${who}] configuration errors:\n- ${errors.join("\n- ")}`);
}
