// Phase 43: announcement access levels and sharing, comments and followers.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addComment, commentsFor, deleteComment, DiscussionError, editComment, notifyFollowers, setCommentShown, setFollowing } from "@/lib/announcement-discussion";
import { readShares, saveShares } from "@/lib/announcement-form";
import { bannerAnnouncements, listConsoleAnnouncements, listPortalAnnouncements, openAnnouncement } from "@/lib/announcements";
import { recordAnnouncements } from "@/lib/record-announcements";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p43.int.test";
const P = "INTP43 ";
type Person = { id: string; name: string; userType: string };
let inGroup: Person; // technician in the technician group
let outside: Person; // technician in no group
let member: Person; // requester in the user group
let stranger: Person; // requester in no group
let techGroupId: string;
let userGroupId: string;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: uids } }, select: { id: true } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: uids.length ? [{ toAddresses: { hasSome: ["tech-in" + MARK, "tech-out" + MARK, "member" + MARK, "stranger" + MARK] } }] : [] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const live = { startsAt: new Date(Date.now() - 60_000) };

beforeAll(async () => {
  await cleanup();
  const mk = async (local: string, name: string, userType: "TECHNICIAN" | "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${local}${MARK}`, name, userType } });
    return { id: u.id, name: u.name, userType };
  };
  inGroup = await mk("tech-in", "P43 Tech In", "TECHNICIAN");
  outside = await mk("tech-out", "P43 Tech Out", "TECHNICIAN");
  member = await mk("member", "P43 Member", "REQUESTER");
  stranger = await mk("stranger", "P43 Stranger", "REQUESTER");
  techGroupId = (await db.technicianGroup.create({ data: { name: `${P}Network team`, members: { create: { userId: inGroup.id } } } })).id;
  userGroupId = (await db.userGroup.create({ data: { name: `${P}Floor 4`, members: { create: { userId: member.id } } } })).id;
  const make = async (key: string, data: object) => {
    ids[key] = (await db.announcement.create({ data: { title: `${P}${key}`, body: `${key} text`, isBanner: true, ...live, ...data } })).id;
  };
  await make("private", { access: "PRIVATE" });
  await make("public", { access: "PUBLIC" });
  await make("techGroup", { access: "SHARED", shares: { create: { technicianGroupId: techGroupId } } });
  await make("userGroup", { access: "SHARED", shares: { create: { userGroupId } } });
  await make("allTechs", { access: "SHARED", shareAllTechnicians: true });
  await make("ownShared", { access: "SHARED", createdById: outside.id, shares: { create: { technicianGroupId: techGroupId } } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const mine = (rows: { title: string }[]) =>
  rows
    .map((r) => r.title)
    .filter((t) => t.startsWith(P))
    .map((t) => t.slice(P.length))
    .sort();

describe("who may read an announcement", () => {
  it("follows the access level and the groups it is shared with, everywhere it is read", async () => {
    expect(mine(await listConsoleAnnouncements(inGroup))).toEqual(["allTechs", "ownShared", "private", "public", "techGroup"]);
    expect(mine(await listConsoleAnnouncements(outside))).toEqual(["allTechs", "ownShared", "private", "public"]);
    expect(mine(await listPortalAnnouncements(member))).toEqual(["public", "userGroup"]);
    expect(mine(await listPortalAnnouncements(stranger))).toEqual(["public"]);
    expect(mine(await listPortalAnnouncements(stranger, { q: "text" }))).toEqual(["public"]);
    // A technician reading in the portal gets the portal's rule.
    expect(mine(await listPortalAnnouncements(inGroup))).toEqual(["public"]);
    // Banners (at most three, newest first) never include what the reader may not read.
    const hidden = [ids.private, ids.techGroup, ids.userGroup, ids.allTechs, ids.ownShared];
    expect((await bannerAnnouncements(stranger, "portal")).some((b) => hidden.includes(b.id))).toBe(false);
    expect((await bannerAnnouncements(outside, "console")).some((b) => b.id === ids.techGroup)).toBe(false);
  });

  it("opens only what the reader may read", async () => {
    expect(await openAnnouncement(ids.private, stranger, "portal")).toBeNull();
    expect(await openAnnouncement(ids.private, stranger, "console")).toBeNull();
    expect(await openAnnouncement(ids.userGroup, stranger, "portal")).toBeNull();
    expect(await openAnnouncement(ids.userGroup, member, "portal")).not.toBeNull();
    expect(await openAnnouncement(ids.techGroup, outside, "console")).toBeNull();
    expect(await openAnnouncement(ids.techGroup, inGroup, "console")).not.toBeNull();
    expect(await openAnnouncement(ids.ownShared, outside, "console")).not.toBeNull();
    expect(await openAnnouncement(ids.private, inGroup, "console")).not.toBeNull();
  });

  it("keeps a record's Shared announcements from technicians outside its groups", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}switch`, requesterId: member.id }, { id: inGroup.id, name: inGroup.name, type: "user" }, { source: "console" });
    await db.announcement.update({ where: { id: ids.techGroup }, data: { requestId: r.id } });
    expect((await recordAnnouncements("request", r.id, inGroup)).map((a) => a.id)).toEqual([ids.techGroup]);
    expect(await recordAnnouncements("request", r.id, outside)).toEqual([]);
  });

  it("reads Share with: only existing groups, at least one when Shared, none otherwise", async () => {
    const fd = (entries: [string, string][]) => {
      const f = new FormData();
      for (const [k, v] of entries) f.append(k, v);
      return f;
    };
    expect((await readShares("SHARED", fd([]))).error).toMatch(/Pick who/);
    expect((await readShares("SHARED", fd([["shareTechnicianGroup", "nope"]]))).error).toMatch(/Pick who/);
    const ok = await readShares("SHARED", fd([["shareTechnicianGroup", techGroupId], ["shareUserGroup", userGroupId], ["shareUserGroup", "nope"]]));
    expect(ok).toEqual({ shares: { shareAllTechnicians: false, technicianGroupIds: [techGroupId], userGroupIds: [userGroupId] } });
    expect(await readShares("PUBLIC", fd([["shareAllTechnicians", "on"]]))).toEqual({ shares: { shareAllTechnicians: false, technicianGroupIds: [], userGroupIds: [] } });
    // Saving a non-shared level drops the old share rows.
    await db.$transaction((tx) => saveShares(tx, ids.userGroup, { shareAllTechnicians: false, technicianGroupIds: [], userGroupIds: [] }));
    expect(await db.announcementShare.count({ where: { announcementId: ids.userGroup } })).toBe(0);
    await db.$transaction((tx) => saveShares(tx, ids.userGroup, ok.shares));
    expect(await db.announcementShare.count({ where: { announcementId: ids.userGroup } })).toBe(2);
  });
});

describe("comments and followers", () => {
  it("keep desk-only comments from requesters, nest replies one level, and tell followers", async () => {
    const id = ids.public;
    await setFollowing(id, stranger, "portal", true);
    await expect(setFollowing(ids.private, stranger, "portal", true)).rejects.toBeInstanceOf(DiscussionError);

    const deskOnly = await addComment(id, inGroup, "console", { body: "Engineers on site at 22:00.", showToRequester: false });
    const shown = await addComment(id, inGroup, "console", { body: "Expect 30 minutes without Wi-Fi.", showToRequester: true });
    // A reply to a reply goes under the same comment.
    const reply = await addComment(id, outside, "console", { body: "Floor 5 too.", showToRequester: true }, shown.id);
    const deeper = await addComment(id, inGroup, "console", { body: "Yes, both floors.", showToRequester: true }, reply.id);
    expect((await db.announcementComment.findUniqueOrThrow({ where: { id: deeper.id } })).parentId).toBe(shown.id);
    await expect(addComment(ids.private, stranger, "portal", { body: "x", showToRequester: true })).rejects.toBeInstanceOf(DiscussionError);
    // Replies are tied to their own announcement.
    await expect(addComment(ids.allTechs, inGroup, "console", { body: "x", showToRequester: false }, shown.id)).rejects.toBeInstanceOf(DiscussionError);

    // The requester's own comment starts private to the desk, whatever they post.
    const asked = await addComment(id, stranger, "portal", { body: "Will the guest network work?", showToRequester: true }, null);
    expect(asked.showToRequester).toBe(false);
    // Answers to the requester's own question reach them when shown to requesters, not otherwise.
    await addComment(id, inGroup, "console", { body: "Yes, it does.", showToRequester: true }, asked.id);
    await addComment(id, inGroup, "console", { body: "Check with network first.", showToRequester: false }, asked.id);
    const answers = await db.emailMessage.findMany({ where: { toAddresses: { has: `stranger${MARK}` } }, select: { textBody: true } });
    expect(answers.some((m) => m.textBody?.includes("Yes, it does."))).toBe(true);
    expect(answers.some((m) => m.textBody?.includes("Check with network first."))).toBe(false);

    const forStranger = await commentsFor(id, stranger, "portal");
    expect(forStranger.map((c) => c.body)).toEqual(["Expect 30 minutes without Wi-Fi.", "Will the guest network work?"]);
    expect(forStranger[1].replies.map((r) => r.body)).toEqual(["Yes, it does."]);
    expect(forStranger[0].replies.map((r) => r.body)).toEqual(["Floor 5 too.", "Yes, both floors."]);
    expect((await commentsFor(id, member, "portal")).map((c) => c.body)).toEqual(["Expect 30 minutes without Wi-Fi."]);
    expect((await commentsFor(id, outside, "console")).map((c) => c.body)).toEqual(["Engineers on site at 22:00.", "Expect 30 minutes without Wi-Fi.", "Will the guest network work?"]);

    // The stranger follows; the desk-only comment never reached them, the shown one did.
    const toStranger = await db.emailMessage.findMany({ where: { toAddresses: { has: `stranger${MARK}` } }, select: { textBody: true } });
    expect(toStranger.some((m) => m.textBody?.includes("Engineers on site"))).toBe(false);
    expect(toStranger.some((m) => m.textBody?.includes("Expect 30 minutes"))).toBe(true);
    expect(toStranger.every((m) => m.textBody?.includes(`/portal/announcements/${id}`))).toBe(true);
    // Commenting follows it; the commenter is not told of their own comment.
    expect(await db.announcementFollower.count({ where: { announcementId: id, userId: inGroup.id } })).toBe(1);
    const toInGroup = await db.emailMessage.findMany({ where: { toAddresses: { has: `tech-in${MARK}` } }, select: { textBody: true } });
    expect(toInGroup.some((m) => m.textBody?.includes("Engineers on site"))).toBe(false);
    expect(toInGroup.some((m) => m.textBody?.includes("Floor 5 too."))).toBe(true);
    expect(deskOnly.showToRequester).toBe(false);
  });

  it("let authors and moderators change comments; deleting takes the replies", async () => {
    const id = ids.allTechs;
    const c = await addComment(id, inGroup, "console", { body: "First", showToRequester: false });
    await addComment(id, outside, "console", { body: "Reply", showToRequester: false }, c.id);
    await expect(editComment(c.id, { ...outside }, "console", { canModerate: false }, { body: "Hijacked", showToRequester: false })).rejects.toBeInstanceOf(DiscussionError);
    await editComment(c.id, inGroup, "console", { canModerate: false }, { body: "First, edited", showToRequester: false });
    expect(await db.announcementComment.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ body: "First, edited" });
    expect((await db.announcementComment.findUniqueOrThrow({ where: { id: c.id } })).editedAt).not.toBeNull();
    await setCommentShown(c.id, outside, "console", { canModerate: true }, true);
    await expect(setCommentShown(c.id, stranger, "portal", { canModerate: true }, false)).rejects.toBeInstanceOf(DiscussionError);
    await deleteComment(c.id, outside, { canModerate: true });
    expect(await db.announcementComment.count({ where: { announcementId: id } })).toBe(0);
  });

  it("tell followers of an edit only while they may still read it", async () => {
    const id = ids.techGroup;
    await setFollowing(id, inGroup, "console", true);
    await db.announcementFollower.create({ data: { announcementId: id, userId: outside.id } }); // followed earlier, no longer in the group
    expect(await notifyFollowers(id, null, { what: "Someone updated the announcement", text: null })).toBe(1);
    await setFollowing(id, inGroup, "console", false);
    expect(await db.announcementFollower.count({ where: { announcementId: id, userId: inGroup.id } })).toBe(0);
  });
});
