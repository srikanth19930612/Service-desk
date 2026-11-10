// Mail filter: rules that stop incoming email from becoming new requests (newsletters,
// no-reply senders, out-of-office storms). Matching mail stays in the mailbox, marked as
// ignored with the rule that caught it. Replies to existing requests are not filtered.
import type { MailFilterKind } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export type FilterRule = { kind: MailFilterKind; value: string };

export const FILTER_KIND_LABEL: Record<MailFilterKind, string> = {
  SENDER: "Sender address is",
  DOMAIN: "Sender domain is",
  SUBJECT: "Subject contains",
};

/** Normalises what an admin typed for a rule; null when it cannot be a valid rule. Pure. */
export function cleanRuleValue(kind: MailFilterKind, raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (!v || v.length > 200) return null;
  if (kind === "SENDER") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null;
  if (kind === "DOMAIN") {
    const d = v.replace(/^@/, "");
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
  }
  return v;
}

/** The first rule the email matches, or null. Domains match their sub-domains too. Pure. */
export function matchFilter(rules: FilterRule[], email: { from: string; subject: string }): FilterRule | null {
  const from = email.from.toLowerCase();
  const domain = from.split("@")[1] ?? "";
  const subject = email.subject.toLowerCase();
  return (
    rules.find((r) => {
      if (r.kind === "SENDER") return from === r.value;
      if (r.kind === "DOMAIN") return domain === r.value || domain.endsWith(`.${r.value}`);
      return subject.includes(r.value);
    }) ?? null
  );
}

export const activeFilterRules = () => db.mailFilterRule.findMany({ where: { isActive: true }, select: { kind: true, value: true } });
