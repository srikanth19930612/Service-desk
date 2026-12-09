// Phase 360: a profile picture. A person uploads, replaces and removes their own in My account; the
// type is read from the file's own bytes; the file lives in storage's "avatars" folder under a name
// made by the server; the picture is served to signed-in people only; an administrator can take one
// away; anonymizing a person removes theirs.
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { removeMyPicture, saveMyPicture } from "@/app/account/actions";
import { removeUserPicture } from "@/app/(console)/admin/users/actions";
import { GET as pictureRoute } from "@/app/avatars/[id]/route";
import { toCurrentUser } from "@/lib/auth/user-context";
import { avatarRefusal, avatarSrc, initialsOf, MAX_AVATAR_BYTES, sniffAvatar } from "@/lib/avatar";
import { AvatarError, readAvatar, removeAvatar, setAvatar } from "@/lib/avatar-store";
import { db } from "@/lib/db";
import { anonymizeUser } from "@/lib/privacy/anonymize-data";
import { getSetting, saveSetting } from "@/lib/settings";
import { removeFiles, saveBuffer, storagePath, storageRoot } from "@/lib/storage";
import { proxy } from "@/proxy";

// The actions and the route read the signed-in person from the session cookie; here the test says who that is.
const session = vi.hoisted(() => ({ userId: "", userType: "REQUESTER", admin: false, signedIn: true }));
vi.mock("@/lib/auth/session", () => ({
  requireUser: async () => ({ id: session.userId, userType: session.userType }),
  requireAdmin: async () => {
    if (!session.admin) throw new Error("NOT_ADMIN");
    return { id: session.userId, name: "INTP360 Admin" };
  },
  getCurrentUser: async () => (session.signedIn ? { id: session.userId, userType: session.userType } : null),
  hashToken: (t: string) => t,
  SESSION_COOKIE: "sd_session",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const MARK = "@p360.int.test";
let ana = "";
let ben = "";
let adam = "";
let savedPrivacy: Awaited<ReturnType<typeof getSetting<"privacy">>>;

// The first bytes of each kind of file, padded: the check reads the bytes, not a real picture.
const pad = (head: number[], size = 64) => Uint8Array.from({ length: size }, (_, i) => head[i] ?? 0);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PNG2 = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, ...ascii("JFIF")]);
const webp = (chunk: string) => pad([...ascii("RIFF"), 0x24, 0, 0, 0, ...ascii("WEBP"), ...ascii(chunk)]);
const GIF = pad(ascii("GIF89a"));
const SVG = Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
const HTML = Uint8Array.from(ascii("<!doctype html><html><body><script>alert(1)</script></body></html>"));
const BMP = pad(ascii("BM"));
const WAV = pad([...ascii("RIFF"), 0x24, 0, 0, 0, ...ascii("WAVEfmt ")]);

const columns = (id: string) => db.user.findUniqueOrThrow({ where: { id }, select: { avatarKey: true, avatarType: true, avatarVersion: true } });
const onDisk = (key: string) =>
  access(storagePath(key)).then(
    () => true,
    () => false,
  );
/** How many files the pictures' folder holds: a refused upload must leave none behind. */
const pictureFiles = async () => (await readdir(path.join(storageRoot(), "avatars")).catch(() => [])).length;
const upload = (data: Uint8Array, name = "me.png", type = "image/png", extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("picture", new File([data as BlobPart], name, { type }));
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return saveMyPicture(undefined, f);
};
const fetchPicture = (id: string, v?: string | null) => pictureRoute(new Request(`http://localhost/avatars/${id}${v ? `?v=${v}` : ""}`), { params: Promise.resolve({ id }) });
const signedInAs = (userId: string, opts: { admin?: boolean; signedIn?: boolean; userType?: string } = {}) => Object.assign(session, { userId, admin: false, signedIn: true, userType: "REQUESTER", ...opts });

async function cleanup() {
  // An anonymized person loses their address, so the name finds them too.
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: MARK } }, { name: { startsWith: "INTP360 " } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  // Their pictures leave storage with them.
  for (const id of ids) await removeAvatar(id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: ids } }] } });
  await db.piiLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { message: { contains: "INTP360 " } }] } });
  await db.userRole.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  savedPrivacy = await getSetting("privacy");
  const mk = async (local: string, name: string, userType: "REQUESTER" | "TECHNICIAN") => (await db.user.create({ data: { email: `${local}${MARK}`, name, userType } })).id;
  ana = await mk("ana", "INTP360 Ana Lopez", "REQUESTER");
  ben = await mk("ben", "INTP360 Ben", "REQUESTER");
  adam = await mk("adam", "INTP360 Adam", "TECHNICIAN");
  const role = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  await db.userRole.create({ data: { userId: adam, roleId: role.id } });
});

beforeEach(async () => {
  for (const id of [ana, ben, adam]) await removeAvatar(id);
  signedInAs(ana);
});

afterAll(async () => {
  await saveSetting("privacy", savedPrivacy);
  await cleanup();
  await db.$disconnect();
});

describe("what kind of file it is, read from its first bytes", () => {
  it("knows a PNG, a JPEG and the three kinds of WebP", () => {
    expect(sniffAvatar(PNG)).toBe("image/png");
    expect(sniffAvatar(JPEG)).toBe("image/jpeg");
    for (const chunk of ["VP8 ", "VP8L", "VP8X"]) expect(sniffAvatar(webp(chunk)), chunk).toBe("image/webp");
  });

  it("takes nothing else: GIF, SVG, a web page, BMP, another RIFF file, a cut-off header, an empty file", () => {
    for (const [name, data] of Object.entries({ GIF, SVG, HTML, BMP, WAV, cut: PNG.slice(0, 7), webpCut: webp("VP8 ").slice(0, 15), riffOther: webp("ALPH"), empty: new Uint8Array() })) {
      expect(sniffAvatar(data), name).toBeNull();
    }
  });

  it("says in plain words why a file is refused, and nothing for one that is fine", () => {
    expect(avatarRefusal(new Uint8Array())).toBe("Choose a picture first.");
    expect(avatarRefusal(GIF)).toMatch(/PNG, JPEG or WebP/);
    expect(avatarRefusal(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], MAX_AVATAR_BYTES + 1))).toMatch(/larger than 2 MB/);
    expect(avatarRefusal(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], MAX_AVATAR_BYTES))).toBeNull();
    expect(avatarRefusal(JPEG)).toBeNull();
  });
});

describe("what shows for a person", () => {
  it("gives the picture's address with its token, and none without a picture", () => {
    expect(avatarSrc({ id: "u1", avatarVersion: "abc123" })).toBe("/avatars/u1?v=abc123");
    for (const none of [{ id: "u1", avatarVersion: null }, { id: "u1" }, null, undefined]) expect(avatarSrc(none)).toBeNull();
  });

  it("falls back to the first letters of the first two words of the name", () => {
    expect(initialsOf("ana maria lopez")).toBe("AM");
    expect(initialsOf("  Ben ")).toBe("B");
    for (const none of ["", "   ", null, undefined]) expect(initialsOf(none)).toBe("?");
  });

  it("carries the token on the signed-in person, so the header needs no further read", () => {
    const base = { id: "u1", email: "a@b.c", name: "A", userType: "REQUESTER" as const, siteId: null, roles: [], technicianGroups: [] };
    expect(toCurrentUser({ ...base, avatarVersion: "tok" }).avatarVersion).toBe("tok");
    expect(toCurrentUser(base).avatarVersion).toBeNull();
  });
});

describe("a person's own picture", () => {
  it("is stored in the pictures' own folder under a name the server made, with the type read from the bytes", async () => {
    expect(await upload(PNG, "../../my holiday <photo>.png")).toMatchObject({ ok: true, message: "Profile picture saved." });
    const row = await columns(ana);
    expect(row.avatarKey).toMatch(/^avatars\/[0-9a-f]{32}$/);
    expect(row.avatarType).toBe("image/png");
    expect(row.avatarVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(new Uint8Array(await readFile(storagePath(row.avatarKey!)))).toEqual(PNG);
    // Nobody else got one.
    for (const other of [ben, adam]) expect(await columns(other)).toEqual({ avatarKey: null, avatarType: null, avatarVersion: null });
  });

  it("goes by the bytes, not by the name or the type the browser states", async () => {
    // A PNG called .gif and stated as a GIF is a PNG.
    expect(await upload(PNG, "animated.gif", "image/gif")).toMatchObject({ ok: true });
    expect((await columns(ana)).avatarType).toBe("image/png");
    // A JPEG stated as a PNG is stored as the JPEG it is.
    expect(await upload(JPEG, "me.png", "image/png")).toMatchObject({ ok: true });
    expect((await columns(ana)).avatarType).toBe("image/jpeg");
    expect(await upload(webp("VP8L"), "me.jpg", "image/jpeg")).toMatchObject({ ok: true });
    expect((await columns(ana)).avatarType).toBe("image/webp");
  });

  it("refuses an SVG, a GIF and a web page dressed as a picture, and keeps the picture there was", async () => {
    await upload(PNG);
    const before = await columns(ana);
    const files = await pictureFiles();
    for (const [name, data] of Object.entries({ SVG, GIF, HTML })) {
      const state = await upload(data, "me.png", "image/png");
      expect(state?.ok, name).toBeUndefined();
      expect(state?.error, name).toMatch(/PNG, JPEG or WebP/);
    }
    expect(await upload(SVG, "me.svg", "image/svg+xml")).toMatchObject({ error: expect.stringMatching(/PNG, JPEG or WebP/) });
    expect(await columns(ana)).toEqual(before);
    expect(await onDisk(before.avatarKey!)).toBe(true);
    expect(await pictureFiles()).toBe(files);
  });

  it("refuses a picture over 2 MB and a form without a file", async () => {
    const big = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], MAX_AVATAR_BYTES + 1);
    expect(await upload(big)).toMatchObject({ error: expect.stringMatching(/larger than 2 MB/) });
    expect(await saveMyPicture(undefined, new FormData())).toMatchObject({ error: "Choose a picture first." });
    expect(await upload(new Uint8Array())).toMatchObject({ error: "Choose a picture first." });
    expect((await columns(ana)).avatarKey).toBeNull();
    // The store checks for itself, whoever calls it.
    await expect(setAvatar(ana, big)).rejects.toBeInstanceOf(AvatarError);
    await expect(setAvatar(ana, GIF)).rejects.toBeInstanceOf(AvatarError);
    expect((await columns(ana)).avatarKey).toBeNull();
  });

  it("replaces the picture: a new file, a new address, and the old file is gone", async () => {
    await upload(PNG);
    const first = await columns(ana);
    await upload(PNG2);
    const second = await columns(ana);
    expect(second.avatarKey).not.toBe(first.avatarKey);
    expect(second.avatarVersion).not.toBe(first.avatarVersion);
    expect(await onDisk(first.avatarKey!)).toBe(false);
    expect(new Uint8Array(await readFile(storagePath(second.avatarKey!)))).toEqual(PNG2);
  });

  it("removes the picture, file included; removing none is no error", async () => {
    await upload(PNG);
    const { avatarKey } = await columns(ana);
    expect(await removeMyPicture()).toMatchObject({ ok: true, message: "Profile picture removed." });
    expect(await columns(ana)).toEqual({ avatarKey: null, avatarType: null, avatarVersion: null });
    expect(await onDisk(avatarKey!)).toBe(false);
    expect(await removeMyPicture()).toMatchObject({ ok: true });
    expect(await removeAvatar(ana)).toBe(false);
  });

  it("is the signed-in person's alone: an id posted with the form changes nobody else", async () => {
    await setAvatar(ben, PNG2);
    const bens = await columns(ben);
    signedInAs(ana);
    expect(await upload(PNG, "me.png", "image/png", { id: ben, userId: ben })).toMatchObject({ ok: true });
    expect(await columns(ben)).toEqual(bens);
    expect((await columns(ana)).avatarKey).not.toBeNull();
    // Removing is Ana's own too.
    await removeMyPicture();
    expect(await columns(ben)).toEqual(bens);
    expect(await onDisk(bens.avatarKey!)).toBe(true);
  });

  it("records who set and removed a picture, without the file's name", async () => {
    await db.auditLog.deleteMany({ where: { entityId: ana } });
    await upload(PNG, "private name.png");
    await removeMyPicture();
    const entries = await db.auditLog.findMany({ where: { entityType: "User", entityId: ana, actorId: ana }, orderBy: { createdAt: "asc" } });
    expect(entries.map((e) => e.changes)).toEqual([{ profilePicture: "set" }, { profilePicture: "removed" }]);
    await db.auditLog.deleteMany({ where: { entityId: ana } });
  });
});

describe("serving the picture", () => {
  it("answers 401 to someone signed out", async () => {
    await setAvatar(ana, PNG);
    signedInAs(ben, { signedIn: false });
    const res = await fetchPicture(ana, (await columns(ana)).avatarVersion);
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type") ?? "").not.toMatch(/image/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });

  it("is not a public path, and the proxy leaves the picture's stricter policy in place", () => {
    // No sign-in cookie: sent to the sign-in page before the route is reached.
    const out = proxy(new NextRequest("http://localhost/avatars/someone?v=1"));
    expect(out.status).toBe(307);
    expect(out.headers.get("location")).toContain("/login");
    // With one: the proxy adds no page policy, which would replace the route's own.
    const through = proxy(new NextRequest("http://localhost/avatars/someone?v=1", { headers: { cookie: "sd_session=x" } }));
    expect(through.status).toBe(200);
    expect(through.headers.get("Content-Security-Policy")).toBeNull();
    // Every page still gets the pages' policy, a page whose address merely begins the same included.
    for (const p of ["/account", "/avatars", "/avatarsx/1"]) {
      expect(proxy(new NextRequest(`http://localhost${p}`, { headers: { cookie: "sd_session=x" } })).headers.get("Content-Security-Policy"), p).toContain("script-src 'self' 'nonce-");
    }
  });

  it("gives any signed-in person another person's picture, as the stored type and nothing more", async () => {
    await setAvatar(ana, JPEG);
    const { avatarVersion } = await columns(ana);
    signedInAs(ben);
    const res = await fetchPicture(ana, avatarVersion);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-disposition")).toBe('inline; filename="profile-picture.jpg"');
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("cache-control")).toBe("private, max-age=86400, immutable");
  });

  it("lets a browser keep only the current address; any other is checked again each time", async () => {
    await setAvatar(ana, PNG);
    const first = (await columns(ana)).avatarVersion;
    expect((await fetchPicture(ana)).headers.get("cache-control")).toBe("private, no-cache");
    expect((await fetchPicture(ana, "0000000000000000")).headers.get("cache-control")).toBe("private, no-cache");
    await setAvatar(ana, PNG2);
    // The replaced picture's address now gives the new picture, and is not kept.
    const stale = await fetchPicture(ana, first);
    expect(new Uint8Array(await stale.arrayBuffer())).toEqual(PNG2);
    expect(stale.headers.get("cache-control")).toBe("private, no-cache");
  });

  it("answers 404 for an unknown person, a person without a picture, and after the picture is removed", async () => {
    expect((await fetchPicture("no-such-person")).status).toBe(404);
    expect((await fetchPicture(ben)).status).toBe(404);
    await setAvatar(ana, PNG);
    const { avatarVersion } = await columns(ana);
    await removeAvatar(ana);
    const gone = await fetchPicture(ana, avatarVersion);
    expect(gone.status).toBe(404);
    expect(gone.headers.get("cache-control")).toBe("private, no-store");
  });

  it("serves nothing when the row is not what the upload wrote: another type, a key outside the folder, a missing file", async () => {
    await setAvatar(ana, PNG);
    const good = await columns(ana);
    await db.user.update({ where: { id: ana }, data: { avatarType: "text/html" } });
    expect((await fetchPicture(ana, good.avatarVersion)).status).toBe(404);
    await db.user.update({ where: { id: ana }, data: { avatarType: "image/svg+xml" } });
    expect(await readAvatar(ana)).toBeNull();
    // A key that points at some other stored file (an attachment's, a real PNG even) is not read,
    // and removing the picture does not remove that file.
    const attachment = await saveBuffer("INTP360 report.png", "image/png", Buffer.from(PNG));
    await db.user.update({ where: { id: ana }, data: { avatarType: "image/png", avatarKey: attachment.storageKey } });
    expect(await readAvatar(ana)).toBeNull();
    expect((await fetchPicture(ana, good.avatarVersion)).status).toBe(404);
    expect(await removeAvatar(ana)).toBe(true);
    expect(await onDisk(attachment.storageKey)).toBe(true);
    await removeFiles([attachment]);
    await db.user.update({ where: { id: ana }, data: { avatarKey: "avatars/../../.env" } });
    expect((await fetchPicture(ana, good.avatarVersion)).status).toBe(404);
    await db.user.update({ where: { id: ana }, data: { avatarKey: "avatars/00000000000000000000000000000000" } });
    expect((await fetchPicture(ana, good.avatarVersion)).status).toBe(404);
    // Put back, so the clean-up finds the real file.
    await db.user.update({ where: { id: ana }, data: good });
    expect((await fetchPicture(ana, good.avatarVersion)).status).toBe(200);
  });
});

describe("an administrator and other people's pictures", () => {
  it("takes a person's picture away, file included, and the audit log says who did", async () => {
    await setAvatar(ana, PNG);
    const { avatarKey } = await columns(ana);
    signedInAs(adam, { admin: true, userType: "TECHNICIAN" });
    expect(await removeUserPicture(ana)).toMatchObject({ ok: true, message: "Profile picture removed." });
    expect(await columns(ana)).toEqual({ avatarKey: null, avatarType: null, avatarVersion: null });
    expect(await onDisk(avatarKey!)).toBe(false);
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityType: "User", entityId: ana, actorId: adam } });
    expect(entry).toMatchObject({ action: "update", changes: { profilePicture: "removed" } });
    // Nothing left to remove.
    expect(await removeUserPicture(ana)).toMatchObject({ error: "This person has no profile picture." });
    await db.auditLog.deleteMany({ where: { entityId: ana } });
  });

  it("is refused to anyone without Setup rights over users, and the picture stays", async () => {
    await setAvatar(ana, PNG);
    const before = await columns(ana);
    signedInAs(ben);
    await expect(removeUserPicture(ana)).rejects.toThrow("NOT_ADMIN");
    expect(await columns(ana)).toEqual(before);
    expect(await onDisk(before.avatarKey!)).toBe(true);
  });

  it("keeps a deactivated person's picture, as their other files are kept", async () => {
    await setAvatar(ana, PNG);
    const { avatarVersion } = await columns(ana);
    await db.user.update({ where: { id: ana }, data: { isActive: false, loginEnabled: false } });
    signedInAs(ben);
    expect((await fetchPicture(ana, avatarVersion)).status).toBe(200);
    await db.user.update({ where: { id: ana }, data: { isActive: true, loginEnabled: true } });
  });

  it("removes the picture of a person who is anonymized, and they cannot get another", async () => {
    await saveSetting("privacy", { ...savedPrivacy, anonymize: true });
    const gone = (await db.user.create({ data: { email: `gone${MARK}`, name: "INTP360 Gone", userType: "REQUESTER" } })).id;
    await setAvatar(gone, PNG);
    const { avatarKey, avatarVersion } = await columns(gone);
    await anonymizeUser(gone, { id: adam }, "INTP360 Erased");
    expect(await columns(gone)).toEqual({ avatarKey: null, avatarType: null, avatarVersion: null });
    expect(await onDisk(avatarKey!)).toBe(false);
    signedInAs(ben);
    expect((await fetchPicture(gone, avatarVersion)).status).toBe(404);
    const files = await pictureFiles();
    await expect(setAvatar(gone, PNG)).rejects.toBeInstanceOf(AvatarError);
    expect((await columns(gone)).avatarKey).toBeNull();
    // The file written before the refusal is taken out again.
    expect(await pictureFiles()).toBe(files);
    await saveSetting("privacy", savedPrivacy);
  });
});
