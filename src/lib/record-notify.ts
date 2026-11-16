// Phase 200: Send notification on changes and releases, as the reference has it (Actions > Send
// Notification): To from the record's roles, the people related to it and typed addresses; Cc and
// Bcc as addresses; a subject and message filled in as the reference fills them. Pure.

export type NotifyKind = "change" | "release";

/** The key of "All change roles" / "All release roles" among the role ticks. */
export const ALL_ROLES = "all";

/** At most this many people on one notification (To, Cc and Bcc together). */
export const MAX_NOTIFY_RECIPIENTS = 100;

/**
 * The people related to the record, as the reference's "Release Users" offers them (only those
 * whose links exist here). The reference's change list did not load, so the change's follow its
 * own associations.
 */
export const NOTIFY_GROUPS = {
  release: [
    { key: "groupMembers", label: "Group members" },
    { key: "requestRequesters", label: "Requesters of requests that initiated the release" },
    { key: "requestTechnicians", label: "Technicians of requests that initiated the release" },
    { key: "changeOwners", label: "Owners of associated changes" },
    { key: "problemTechnicians", label: "Technicians of problems that initiated the release" },
    { key: "projectOwners", label: "Owners of associated projects" },
    { key: "milestoneOwners", label: "Owners of associated milestones" },
  ],
  change: [
    { key: "groupMembers", label: "Group members" },
    { key: "requestRequesters", label: "Requesters of requests that initiated the change" },
    { key: "requestTechnicians", label: "Technicians of requests that initiated the change" },
    { key: "problemTechnicians", label: "Technicians of associated problems" },
    { key: "releaseManagers", label: "Managers of associated releases" },
    { key: "projectOwners", label: "Owners of associated projects" },
  ],
} as const satisfies Record<NotifyKind, readonly { key: string; label: string }[]>;

export type NotifyGroupKey = (typeof NOTIFY_GROUPS)[NotifyKind][number]["key"];

export const NOUN: Record<NotifyKind, { lower: string; title: string }> = {
  change: { lower: "change", title: "Change" },
  release: { lower: "release", title: "Release" },
};

/** The subject and message the form starts with, in the reference's words (without its ## thread markers). */
export function notifyDefaults(kind: NotifyKind, ref: string, title: string, url: string) {
  const { title: Noun } = NOUN[kind];
  return {
    subject: kind === "release" ? `Notification for Release with ID: ${ref}.` : `Notification for Change ID: ${ref}`,
    message: `${Noun} title: ${title}\n${Noun} link: ${url}`,
  };
}

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** Typed addresses (commas, semicolons, spaces or new lines between them): each once, in lower case, and those that are not addresses. */
export function parseAddresses(raw: unknown): { ok: string[]; bad: string[] } {
  const parts = String(raw ?? "")
    .split(/[\s,;]+/)
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  const ok: string[] = [];
  const bad: string[] = [];
  for (const p of parts) {
    if (!EMAIL.test(p) || p.length > 254) {
      if (!bad.includes(p)) bad.push(p);
    } else if (!ok.includes(p)) ok.push(p);
  }
  return { ok, bad };
}

/** The ticked role keys and related-people groups, each once; unknown groups are dropped (roles are checked against the record's). */
export function readNotifyPicks(kind: NotifyKind, roles: unknown, groups: unknown) {
  const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x).trim()).filter(Boolean);
  const known = NOTIFY_GROUPS[kind].map((g) => g.key as string);
  return {
    roles: [...new Set(list(roles))].slice(0, 50),
    groups: [...new Set(list(groups))].filter((g) => known.includes(g)) as NotifyGroupKey[],
  };
}

/**
 * The final To, Cc and Bcc: each address once, in the first field it appears in (To, then Cc,
 * then Bcc), so nobody gets the mail twice.
 */
export function splitRecipients(to: string[], cc: string[], bcc: string[]) {
  const seen = new Set<string>();
  const take = (list: string[]) => list.map((a) => a.toLowerCase()).filter((a) => (seen.has(a) ? false : (seen.add(a), true)));
  const t = take(to);
  const c = take(cc);
  const b = take(bcc);
  return { to: t, cc: c, bcc: b, total: t.length + c.length + b.length };
}
