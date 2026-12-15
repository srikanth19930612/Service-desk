// Phase 359: each person's accessibility options (My account). One JSON value on their own user
// row; a value that is missing or broken reads as all off; saving writes the signed-in person's row
// and nobody else's; the message duration is a technician's to set.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { saveAccessibility } from "@/app/account/actions";
import { accessibilityAttributes, accessibilityFromForm, accessibilityToStore, MESSAGE_DURATIONS, NO_ACCESSIBILITY, parseAccessibility } from "@/lib/accessibility";
import { accessibilityFor, saveAccessibilityForm } from "@/lib/accessibility-store";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { LONG_MESSAGE_MS, messageStayMs } from "@/lib/message-stay";

// The action reads the signed-in person from the session cookie; here the test says who that is.
const session = vi.hoisted(() => ({ userId: "", userType: "REQUESTER" }));
vi.mock("@/lib/auth/session", () => ({
  requireUser: async () => ({ id: session.userId, userType: session.userType }),
  hashToken: (t: string) => t,
  SESSION_COOKIE: "sd_session",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const MARK = "@p359.int.test";
let ana = "";
let ben = "";
let tess = "";

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const stored = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id }, select: { accessibility: true } })).accessibility;

beforeAll(async () => {
  await cleanup();
  const mk = async (local: string, name: string, userType: "REQUESTER" | "TECHNICIAN") => (await db.user.create({ data: { email: `${local}${MARK}`, name, userType } })).id;
  ana = await mk("ana", "INTP359 Ana", "REQUESTER");
  ben = await mk("ben", "INTP359 Ben", "REQUESTER");
  tess = await mk("tess", "INTP359 Tess", "TECHNICIAN");
});

beforeEach(async () => {
  await db.user.updateMany({ where: { email: { endsWith: MARK } }, data: { accessibility: Prisma.DbNull } });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("reading a stored value", () => {
  it("reads nothing, and anything that is not a set of options, as all off", () => {
    for (const broken of [null, undefined, "more", 7, true, ["underlineLinks"], []]) expect(parseAccessibility(broken)).toEqual(NO_ACCESSIBILITY);
  });

  it("keeps the keys it knows, reads a wrong value as off, and drops the rest", () => {
    expect(parseAccessibility({ underlineLinks: true, strongFocus: "yes", moreContrast: 1, readingMask: true, messages: "forever", extra: { deep: true } })).toEqual({
      ...NO_ACCESSIBILITY,
      underlineLinks: true,
      readingMask: true,
    });
    expect(parseAccessibility({ messages: "stay" })).toEqual({ ...NO_ACCESSIBILITY, messages: "stay" });
  });

  it("stores only what is switched on, and nothing at all when everything is off", () => {
    expect(accessibilityToStore(NO_ACCESSIBILITY)).toBeNull();
    expect(accessibilityToStore({ ...NO_ACCESSIBILITY, reduceMotion: true, messages: "long" })).toEqual({ reduceMotion: true, messages: "long" });
  });
});

describe("what the page carries", () => {
  it("puts one attribute on the page per option switched on, and none for one that is off", () => {
    const none = accessibilityAttributes(NO_ACCESSIBILITY);
    expect(Object.values(none).every((v) => v === undefined)).toBe(true);
    expect(accessibilityAttributes({ underlineLinks: true, strongFocus: true, moreContrast: true, reduceMotion: true, readingMask: true, messages: "stay" })).toEqual({
      "data-links": "underline",
      "data-focus": "strong",
      "data-contrast": "more",
      "data-motion": "reduce",
      "data-messages": "stay",
    });
  });

  it("gives a message its own time, the longer time, or no end", () => {
    expect(messageStayMs(undefined, 6000)).toBe(6000);
    expect(messageStayMs("something else", 6000)).toBe(6000);
    expect(messageStayMs("long", 6000)).toBe(LONG_MESSAGE_MS);
    // A message that already stays longer than "Longer" is not cut short.
    expect(messageStayMs("long", 45_000)).toBe(45_000);
    expect(messageStayMs("stay", 6000)).toBeNull();
    expect(Object.keys(MESSAGE_DURATIONS)).toEqual(["standard", "long", "stay"]);
  });
});

describe("the form", () => {
  it("reads a ticked box as on and a box that is not posted as off", () => {
    const next = accessibilityFromForm(form({ underlineLinks: "on", readingMask: "on" }), { ...NO_ACCESSIBILITY, strongFocus: true }, false);
    expect(next).toEqual({ ...NO_ACCESSIBILITY, underlineLinks: true, readingMask: true });
  });

  it("takes the message duration only where it is offered, and only a value on the list", () => {
    const has = { ...NO_ACCESSIBILITY, messages: "long" as const };
    expect(accessibilityFromForm(form({ messages: "stay" }), has, true).messages).toBe("stay");
    expect(accessibilityFromForm(form({ messages: "stay" }), has, false).messages).toBe("long");
    expect(accessibilityFromForm(form({ messages: "an hour" }), has, true).messages).toBe("long");
    expect(accessibilityFromForm(form({}), has, true).messages).toBe("long");
  });
});

describe("saving", () => {
  it("starts with nothing stored, which reads as all off", async () => {
    expect(await stored(ana)).toBeNull();
    expect(await accessibilityFor(ana)).toEqual(NO_ACCESSIBILITY);
  });

  it("writes the signed-in person's own row and leaves everybody else's alone", async () => {
    session.userId = ana;
    session.userType = "REQUESTER";
    // A posted id of somebody else changes nothing: the action never reads one.
    const res = await saveAccessibility(undefined, form({ underlineLinks: "on", moreContrast: "on", userId: ben, id: ben }));
    expect(res).toEqual({ ok: true, message: "Accessibility options saved." });
    expect(await stored(ana)).toEqual({ underlineLinks: true, moreContrast: true });
    expect(await stored(ben)).toBeNull();
    expect(await stored(tess)).toBeNull();
    expect(await accessibilityFor(ana)).toEqual({ ...NO_ACCESSIBILITY, underlineLinks: true, moreContrast: true });
  });

  it("goes back to nothing stored when every option is switched off", async () => {
    session.userId = ana;
    session.userType = "REQUESTER";
    await saveAccessibility(undefined, form({ strongFocus: "on" }));
    expect(await stored(ana)).toEqual({ strongFocus: true });
    await saveAccessibility(undefined, form({}));
    expect(await stored(ana)).toBeNull();
  });

  it("lets a technician choose the message duration, and keeps a requester's as it is", async () => {
    session.userId = tess;
    session.userType = "TECHNICIAN";
    await saveAccessibility(undefined, form({ reduceMotion: "on", messages: "stay" }));
    expect(await stored(tess)).toEqual({ reduceMotion: true, messages: "stay" });
    await saveAccessibility(undefined, form({ messages: "standard" }));
    expect(await stored(tess)).toBeNull();

    // A requester's form has no such field; one posted anyway is not taken.
    session.userId = ana;
    session.userType = "REQUESTER";
    await saveAccessibility(undefined, form({ readingMask: "on", messages: "stay" }));
    expect(await stored(ana)).toEqual({ readingMask: true });
    // Somebody who was a technician keeps the duration they chose then.
    await saveAccessibilityForm({ id: ben, userType: "TECHNICIAN" }, form({ messages: "long" }));
    session.userId = ben;
    await saveAccessibility(undefined, form({ underlineLinks: "on", messages: "standard" }));
    expect(await stored(ben)).toEqual({ underlineLinks: true, messages: "long" });
  });

  it("reads a broken stored value as all off, and the next save replaces it", async () => {
    await db.user.update({ where: { id: ana }, data: { accessibility: ["nonsense", 3] } });
    expect(await accessibilityFor(ana)).toEqual(NO_ACCESSIBILITY);
    await db.user.update({ where: { id: ana }, data: { accessibility: { moreContrast: "very", messages: 12, underlineLinks: true } } });
    expect(await accessibilityFor(ana)).toEqual({ ...NO_ACCESSIBILITY, underlineLinks: true });
    session.userId = ana;
    session.userType = "REQUESTER";
    await saveAccessibility(undefined, form({ reduceMotion: "on" }));
    expect(await stored(ana)).toEqual({ reduceMotion: true });
  });
});
