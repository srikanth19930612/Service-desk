// Phase 270: reminders when a change's or a release's Next review on comes (the Review stage's
// date, Phase 205). The rules of Setup > Notification rules > Change and > Release, "Change
// review due" and "Release review due", go to the roles picked on them (at first the reviewer
// and the change owner, or the release manager), the hours the rule says before the review, or
// when its time comes when the box is empty.
//
// Each record is reminded once per review date: the date is stamped on it whether or not the
// rule is on, so switching the rule on later sends no old news, and a new date sends again.
// Records in the trash or closed (cancelled ones too) are not reminded. People whose roles do not
// show them the Review stage (Setup > Change / Release roles: View) are left out, as on the
// record's Stages tab; people who are not technicians get the mail without a console link.
import { loadUserContext } from "@/lib/auth/user-context";
import { CHANGE_ROLES } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import type { MailPerson } from "@/lib/mail/personal";
import { notifyEvent } from "@/lib/notify-event";
import { RELEASE_ROLES } from "@/lib/releases/stages";
import { NOTIFICATION_EVENTS, pickedFor } from "@/lib/requests/notification-events";
import { getSetting } from "@/lib/settings";
import { holdersOfKeys, stageRights, type StageModuleKey } from "@/lib/stage-roles";
import { formatDateTimeFor } from "@/lib/time";

const HOUR = 3_600_000;
/** Records looked at per run, the earliest review first; the rest wait for the next run. */
const BATCH = 500;

type Due = { id: string; number: number; title: string; nextReviewAt: Date; people: (string | null)[] };

/** The rule's row, its picked role keys and whether it is on (its default when never saved). */
async function rule(event: string) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event);
  if (!def) throw new Error(`Unknown notification event "${event}".`);
  const row = await db.notificationTemplate.findUnique({ where: { event }, select: { enabled: true, recipients: true, leadDays: true } });
  return { on: row ? row.enabled : def.defaultEnabled !== false, keys: pickedFor(def, row), hours: Math.max(0, row?.leadDays ?? 0) };
}

/**
 * Stamps the record's review date as dealt with, unless another run already did. Plain SQL:
 * the stamp is bookkeeping and must not change the record's "updated" time.
 */
async function claim(module: StageModuleKey, id: string, when: Date) {
  const n =
    module === "CHANGE"
      ? await db.$executeRaw`UPDATE "Change" SET "reviewSentFor" = ${when} WHERE id = ${id} AND "reviewSentFor" IS DISTINCT FROM ${when}`
      : await db.$executeRaw`UPDATE "Release" SET "reviewSentFor" = ${when} WHERE id = ${id} AND "reviewSentFor" IS DISTINCT FROM ${when}`;
  return n === 1;
}

/** Of these people, the active ones the record's roles let see its Review stage. */
async function reviewReaders(module: StageModuleKey, recordId: string, ids: (string | null | undefined)[]) {
  const users = await db.user.findMany({ where: { id: { in: [...new Set(ids.filter((x): x is string => Boolean(x)))] }, isActive: true }, select: { id: true, email: true, userType: true } });
  const out: typeof users = [];
  for (const u of users) {
    // People who cannot sign in have no permissions; their roles on the record still decide.
    const who = (await loadUserContext(u.id)) ?? { id: u.id, grants: [], groupIds: [], siteIds: [] };
    if ((await stageRights(who, module, recordId))?.canView("review")) out.push(u);
  }
  return out;
}

/** Sends one record's reminder to its readers: technicians with the link, others without. */
async function remind(module: StageModuleKey, event: string, r: Due, ref: string) {
  const readers = await reviewReaders(module, r.id, r.people);
  const key = module === "CHANGE" ? "change" : "release";
  const values = (person: MailPerson | null) => ({ [`${key}.ref`]: ref, [`${key}.title`]: r.title, [`${key}.reviewAt`]: formatDateTimeFor(person, r.nextReviewAt), "actor.name": "The system" });
  const entity = { entityType: module === "CHANGE" ? "Change" : "Release", entityId: r.id };
  const url = `${appUrl()}/${module === "CHANGE" ? "changes" : "releases"}/${r.number}?tab=stages#stage-review`;
  let sent = false;
  for (const tech of [true, false]) {
    const to = readers.filter((u) => (u.userType === "TECHNICIAN") === tech).map((u) => u.email);
    if (!to.length) continue;
    const link = tech ? { label: module === "CHANGE" ? "Open the change" : "Open the release", url } : null;
    sent = (await notifyEvent(db, event, values, to, { ...entity, link })) || sent;
  }
  return sent;
}

// Only records with a review date not yet dealt with are read, so the ones already reminded
// never crowd out newer ones.

/** Open changes whose review time, less the rule's hours, has come and is not yet dealt with. */
async function dueChanges(horizon: Date, keys: string[]): Promise<Due[]> {
  const ids = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Change"
    WHERE NOT "isDeleted" AND "completedAt" IS NULL AND "nextReviewAt" <= ${horizon} AND "nextReviewAt" IS DISTINCT FROM "reviewSentFor"
    ORDER BY "nextReviewAt", number
    LIMIT ${BATCH}`;
  const rows = await db.change.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    orderBy: [{ nextReviewAt: "asc" }, { number: "asc" }],
    include: { cab: { select: { members: { select: { user: { select: { id: true, isActive: true } } } } } } },
  });
  const out: Due[] = [];
  for (const c of rows) {
    if (!c.nextReviewAt) continue;
    const record = c as unknown as Record<string, string | null>;
    const people = [
      ...CHANGE_ROLES.filter((r) => keys.includes(r.key)).map((r) => record[r.field]),
      ...(await holdersOfKeys("CHANGE", c.id, keys)),
      ...(keys.includes("cab") ? (c.cab?.members ?? []).filter((m) => m.user.isActive).map((m) => m.user.id) : []),
    ];
    out.push({ id: c.id, number: c.number, title: c.title, nextReviewAt: c.nextReviewAt, people });
  }
  return out;
}

/** Open releases whose review time, less the rule's hours, has come and is not yet dealt with. */
async function dueReleases(horizon: Date, keys: string[]): Promise<Due[]> {
  const ids = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Release"
    WHERE NOT "isDeleted" AND "completedAt" IS NULL AND "nextReviewAt" <= ${horizon} AND "nextReviewAt" IS DISTINCT FROM "reviewSentFor"
    ORDER BY "nextReviewAt", number
    LIMIT ${BATCH}`;
  const rows = await db.release.findMany({ where: { id: { in: ids.map((r) => r.id) } }, orderBy: [{ nextReviewAt: "asc" }, { number: "asc" }] });
  const out: Due[] = [];
  for (const r of rows) {
    if (!r.nextReviewAt) continue;
    const record = r as unknown as Record<string, string | null>;
    const people = [...RELEASE_ROLES.filter((x) => keys.includes(x.key)).map((x) => record[x.field]), ...(await holdersOfKeys("RELEASE", r.id, keys))];
    out.push({ id: r.id, number: r.number, title: r.title, nextReviewAt: r.nextReviewAt, people });
  }
  return out;
}

/** The worker's pass (every 15 minutes): changes' and releases' reviews coming up or come. */
export async function sendReviewReminders(now = new Date()) {
  const itsm = await getSetting("itsm");
  const kinds = [
    { module: "CHANGE" as const, event: "change.review.due", load: dueChanges, prefix: itsm.changePrefix },
    { module: "RELEASE" as const, event: "release.review.due", load: dueReleases, prefix: itsm.releasePrefix },
  ];
  const result = { checked: 0, sent: 0 };
  for (const k of kinds) {
    const r = await rule(k.event);
    const due = await k.load(new Date(now.getTime() + r.hours * HOUR), r.keys);
    result.checked += due.length;
    for (const d of due) {
      // Stamped first, rule on or off; only the run that stamps it sends.
      if (!(await claim(k.module, d.id, d.nextReviewAt))) continue;
      if (r.on && (await remind(k.module, k.event, d, `${k.prefix}${d.number}`))) result.sent++;
    }
  }
  return result;
}
