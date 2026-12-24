// Phase 360: profile pictures on the user record and in storage. Server only. A picture lives in
// storage's own "avatars" folder under a name made here; the user row keeps the key, the checked
// type and a token for the picture's address. The file a picture replaces, and the file of a
// picture that is removed, leave storage once the row no longer points at them.
import { randomBytes } from "node:crypto";
import { avatarRefusal, isAvatarType, sniffAvatar, type AvatarType } from "@/lib/avatar";
import { db } from "@/lib/db";
import { bytesRefusal } from "@/lib/scan/service";
import { readStoredFile, removeStoredFile, saveBufferIn } from "@/lib/storage";

export const AVATAR_FOLDER = "avatars";
/** What saveBufferIn makes in that folder. A row's key is read or removed only when it is one of these, whatever the row says. */
const AVATAR_KEY = new RegExp(`^${AVATAR_FOLDER}/[0-9a-f]{32}$`);

/** Removes a picture's file; a key that is not a picture's is left alone. */
export async function removeAvatarFile(key: string | null | undefined) {
  if (key && AVATAR_KEY.test(key)) await removeStoredFile(key);
}

/** A file that cannot be a profile picture; the message is for the person. */
export class AvatarError extends Error {}

/**
 * Makes `data` this person's picture. The size and the type (from the bytes) are checked here,
 * whatever the caller did; the checked type is what is stored and later served. Returns the new
 * address token.
 */
export async function setAvatar(userId: string, data: Uint8Array): Promise<{ version: string; type: AvatarType }> {
  const refusal = avatarRefusal(data);
  if (refusal) throw new AvatarError(refusal);
  const type = sniffAvatar(data)!;
  // Phase 432: scanned like any file from outside.
  const malware = await bytesRefusal("profile picture", data);
  if (malware) throw new AvatarError(malware);
  const key = await saveBufferIn(AVATAR_FOLDER, data, { scan: false });
  const version = randomBytes(8).toString("hex");
  let old: string | null = null;
  try {
    old = await db.$transaction(async (tx) => {
      // The same row lock as the other per-person settings: two uploads at once leave one picture and no stray file.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { avatarKey: true, anonymizedAt: true } });
      if (user.anonymizedAt) throw new AvatarError("This person was anonymized: they have no picture.");
      await tx.user.update({ where: { id: userId }, data: { avatarKey: key, avatarType: type, avatarVersion: version } });
      return user.avatarKey;
    });
  } catch (err) {
    // The row was not changed: the file just written is nobody's.
    await removeAvatarFile(key);
    throw err;
  }
  if (old !== key) await removeAvatarFile(old);
  return { version, type };
}

/** Takes this person's picture away, file included. False when they had none. */
export async function removeAvatar(userId: string): Promise<boolean> {
  const old = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { avatarKey: true } });
    if (!user?.avatarKey) return null;
    await tx.user.update({ where: { id: userId }, data: { avatarKey: null, avatarType: null, avatarVersion: null } });
    return user.avatarKey;
  });
  await removeAvatarFile(old);
  return Boolean(old);
}

/**
 * A person's picture as it is served: the bytes, the stored (checked) type and the current
 * address token. Null when there is no such person, they have no picture, the stored type is not
 * one of the three, or the file is gone.
 */
export async function readAvatar(userId: string): Promise<{ data: Buffer; type: AvatarType; version: string } | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { avatarKey: true, avatarType: true, avatarVersion: true } });
  if (!user?.avatarKey || !user.avatarVersion || !isAvatarType(user.avatarType)) return null;
  // Only a file of the pictures' own folder is read: never another stored file (an attachment's).
  if (!AVATAR_KEY.test(user.avatarKey)) return null;
  try {
    return { data: await readStoredFile(user.avatarKey), type: user.avatarType, version: user.avatarVersion };
  } catch {
    return null;
  }
}
