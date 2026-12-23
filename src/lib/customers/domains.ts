// Phase 421: mail domains of customers, the pure parts. A person who writes from a customer's
// domain belongs to that customer. Public mail services (gmail.com and the like) are shared by
// everyone, so they can never be a customer's domain.

/** Mail services anyone can have an address at. */
export const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.in", "hotmail.com", "hotmail.co.uk", "live.com", "live.in", "msn.com",
  "yahoo.com", "yahoo.in", "yahoo.co.in", "yahoo.co.uk", "ymail.com", "rocketmail.com", "rediffmail.com", "rediff.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me",
  "gmx.com", "gmx.net", "mail.com", "yandex.com", "tutanota.com", "fastmail.com",
]);

const DOMAIN = /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** The domain of a mail address, lower case; null when it has none. */
export function domainOf(email: string | null | undefined): string | null {
  const at = (email ?? "").lastIndexOf("@");
  if (at < 1) return null;
  const domain = (email as string).slice(at + 1).trim().toLowerCase();
  return DOMAIN.test(domain) ? domain : null;
}

/**
 * What someone typed as a domain, tidied: lower case, without "@", "https://", "www." or a path.
 * Null when it is not a domain.
 */
export function cleanDomain(input: string): string | null {
  const d = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^.*@/, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/\.$/, "");
  return DOMAIN.test(d) ? d : null;
}

/** The second-level names many countries register under (co.in, com.au, ac.uk): never one company's. */
const SHARED_SECOND_LEVEL: ReadonlySet<string> = new Set(["co", "com", "org", "net", "gov", "ac", "edu", "nic", "res", "gen", "firm", "ind", "mil", "ltd", "plc"]);

/** Why a domain cannot be a customer's, in plain words, or null when it can. */
export function domainRefusal(domain: string): string | null {
  if (PUBLIC_MAIL_DOMAINS.has(domain)) return `${domain} is a public mail service: anyone can have an address there, so it cannot belong to one customer.`;
  const labels = domain.split(".");
  if (labels.length === 2 && labels[1].length === 2 && SHARED_SECOND_LEVEL.has(labels[0])) return `${domain} is shared by every company registered under it. Give the customer's own name, such as acme.${domain}.`;
  return null;
}

/** The domains in a box of text (one a line, or parted by commas, semicolons or spaces): the good ones once each, and what could not be read. */
export function parseDomains(text: string | null | undefined): { domains: string[]; bad: string[] } {
  const domains: string[] = [];
  const bad: string[] = [];
  for (const piece of (text ?? "").split(/[\s,;]+/).filter(Boolean)) {
    const d = cleanDomain(piece);
    if (!d) bad.push(piece);
    else if (!domains.includes(d)) domains.push(d);
  }
  return { domains, bad };
}

/**
 * The domains to look a mail domain up under, nearest first: itself, then each parent that still
 * has two labels (mail.acme.co.in, acme.co.in, co.in). A customer's domain covers its subdomains.
 */
export function lookupDomains(domain: string): string[] {
  const labels = domain.split(".");
  const out: string[] = [];
  for (let i = 0; i + 2 <= labels.length; i++) out.push(labels.slice(i).join("."));
  return out;
}