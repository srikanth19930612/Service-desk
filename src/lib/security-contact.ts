// Phase 416: /.well-known/security.txt (RFC 9116), so that someone who finds a weakness in this
// desk knows whom to tell. The contact is the server owner's to name (SECURITY_CONTACT in
// .env.deploy): an email address, or an https address of a page that says how to report.

const DAY_MS = 86_400_000;

/** The contact as the file names it ("mailto:..." or an https address), or null when it is not one. Pure. */
export function securityContact(raw: string | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value || /[\r\n]/.test(value) || value.length > 300) return null;
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)) return `mailto:${value}`;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "mailto:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The file, or null when no contact is set. "Expires" is 180 days ahead, at midnight: the file is
 * written on each request, so it never goes stale while the desk runs. Pure but for the defaults.
 */
export function securityTxt(env: Record<string, string | undefined> = process.env, now = new Date()): string | null {
  const contact = securityContact(env.SECURITY_CONTACT);
  if (!contact) return null;
  const expires = new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS + 180 * DAY_MS).toISOString();
  const lines = [`Contact: ${contact}`, `Expires: ${expires}`, "Preferred-Languages: en"];
  const base = (env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (base.startsWith("https://")) lines.push(`Canonical: ${base}/.well-known/security.txt`);
  return `${lines.join("\n")}\n`;
}