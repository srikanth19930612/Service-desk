// Phase 418: the privacy notice's settings, who still has to acknowledge it, and the acknowledgement.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { nextNotice, noticeAsks, noticeDue, type NoticeInput } from "./notice";

/** Whether this signed-in person is sent to the notice before anything else. */
export async function privacyNoticeDue(user: { id: string; userType: string }): Promise<boolean> {
  const notice = await getSetting("privacyNotice");
  if (!noticeAsks(notice, user.userType)) return false;
  const person = await db.user.findUnique({ where: { id: user.id }, select: { privacyAckVersion: true } });
  return noticeDue(notice, { userType: user.userType, privacyAckVersion: person?.privacyAckVersion ?? null });
}

/** Saves the notice; returns what was stored and whether everyone is asked again. */
export async function savePrivacyNotice(input: NoticeInput, actorId: string, now = new Date()) {
  return db.$transaction(async (tx) => {
    const was = await getSetting("privacyNotice", tx);
    const next = nextNotice(was, input, now);
    await saveSetting("privacyNotice", next, tx);
    await audit({ actorId, action: "update", entityType: "Setting.privacyNotice", changes: { enabled: next.enabled, version: next.version, askTechnicians: next.askTechnicians, askRequesters: next.askRequesters, textChanged: next.version !== was.version } }, tx);
    return { notice: next, raised: next.version !== was.version };
  });
}

/** Records that this person read the current version. Returns false when there is nothing to acknowledge. */
export async function acknowledgeNotice(user: { id: string; userType: string }, ip: string | null, now = new Date()): Promise<boolean> {
  const notice = await getSetting("privacyNotice");
  if (!noticeAsks(notice, user.userType)) return false;
  const done = await db.user.updateMany({
    where: { id: user.id, OR: [{ privacyAckVersion: null }, { privacyAckVersion: { lt: notice.version } }] },
    data: { privacyAckVersion: notice.version, privacyAckAt: now },
  });
  if (done.count) await audit({ actorId: user.id, action: "privacy.notice_acknowledged", entityType: "User", entityId: user.id, ipAddress: ip, changes: { version: notice.version } });
  return true;
}

/** How many of the people who are asked have acknowledged the current version. */
export async function acknowledgementCounts() {
  const notice = await getSetting("privacyNotice");
  const kinds = [...(notice.askTechnicians ? (["TECHNICIAN"] as const) : []), ...(notice.askRequesters ? (["REQUESTER"] as const) : [])];
  if (!notice.version || !kinds.length) return { asked: 0, acknowledged: 0 };
  const where = { isActive: true, loginEnabled: true, anonymizedAt: null, userType: { in: [...kinds] } };
  const [asked, acknowledged] = await Promise.all([db.user.count({ where }), db.user.count({ where: { ...where, privacyAckVersion: { gte: notice.version } } })]);
  return { asked, acknowledged };
}