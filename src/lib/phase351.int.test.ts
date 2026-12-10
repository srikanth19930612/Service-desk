// Phase 351: Follow / Following on each row of the portal's announcements list and home widget.
// The rows read their state from listPortalAnnouncements, so these check what a row may show and do.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DiscussionError, setFollowing } from "@/lib/announcement-discussion";
import { listPortalAnnouncements } from "@/lib/announcements";
import { db } from "@/lib/db";

const MARK = "@p351.int.test";
const P = "INTP351 ";
type Person = { id: string; name: string; userType: string };
let ana: Person;
let ben: Person;
const ids: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (local: string, name: string) => {
    const u = await db.user.create({ data: { email: `${local}${MARK}`, name, userType: "REQUESTER" } });
    return { id: u.id, name: u.name, userType: "REQUESTER" };
  };
  ana = await mk("ana", "P351 Ana");
  ben = await mk("ben", "P351 Ben");
  const startsAt = new Date(Date.now() - 60_000);
  const make = async (key: string, access: "PUBLIC" | "PRIVATE") => {
    ids[key] = (await db.announcement.create({ data: { title: `${P}${key}`, body: `${key} text`, startsAt, access } })).id;
  };
  await make("lift", "PUBLIC");
  await make("canteen", "PUBLIC");
  await make("rota", "PRIVATE");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The row's state as the list and the widget read it: title -> following. */
async function rows(reader: Person, take?: number) {
  const list = await listPortalAnnouncements(reader, { q: P.trim(), take });
  return Object.fromEntries(list.map((a) => [a.title.slice(P.length), a.followers.length > 0]));
}

describe("following from a row", () => {
  it("shows each requester their own state only, and follows and unfollows", async () => {
    expect(await rows(ana)).toEqual({ lift: false, canteen: false });
    await setFollowing(ids.lift, ana, "portal", true);
    expect(await rows(ana)).toEqual({ lift: true, canteen: false });
    // Ana following says nothing on Ben's rows.
    expect(await rows(ben)).toEqual({ lift: false, canteen: false });
    await setFollowing(ids.lift, ben, "portal", true);
    await setFollowing(ids.lift, ana, "portal", false);
    expect(await rows(ana)).toEqual({ lift: false, canteen: false });
    expect(await rows(ben)).toEqual({ lift: true, canteen: false });
  });

  it("follows once however often the button is pressed", async () => {
    await setFollowing(ids.canteen, ana, "portal", true);
    await setFollowing(ids.canteen, ana, "portal", true);
    expect(await db.announcementFollower.count({ where: { announcementId: ids.canteen, userId: ana.id } })).toBe(1);
    await setFollowing(ids.canteen, ana, "portal", false);
    await setFollowing(ids.canteen, ana, "portal", false);
    expect(await db.announcementFollower.count({ where: { announcementId: ids.canteen, userId: ana.id } })).toBe(0);
  });

  it("carries the state in the home widget's short list too", async () => {
    await setFollowing(ids.canteen, ben, "portal", true);
    // One row only, with its own state (Ben follows both by now).
    expect(Object.values(await rows(ben, 1))).toEqual([true]);
    await setFollowing(ids.canteen, ben, "portal", false);
  });

  it("never follows an announcement the requester may not read, and lists no row for it", async () => {
    expect(Object.keys(await rows(ana))).not.toContain("rota");
    await expect(setFollowing(ids.rota, ana, "portal", true)).rejects.toBeInstanceOf(DiscussionError);
    expect(await db.announcementFollower.count({ where: { announcementId: ids.rota } })).toBe(0);
  });
});
