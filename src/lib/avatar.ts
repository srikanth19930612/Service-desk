// Phase 360: a person's profile picture, the pure parts. The picture is shown in a round frame in
// place of the person's initials. Only PNG, JPEG and WebP are taken, and the type is read from the
// file's own first bytes: the file's name and the type the browser states are never trusted.
// Nothing here resizes or re-encodes (no image library is installed): the file is kept as uploaded,
// so the size limit is the guard.

/** The types a profile picture may have, with the extension its download name gets. */
export const AVATAR_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" } as const;
export type AvatarType = keyof typeof AVATAR_TYPES;
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
/** What the file box offers; the server decides by the bytes whatever is picked. */
export const AVATAR_ACCEPT = Object.keys(AVATAR_TYPES).join(",");

export const isAvatarType = (v: unknown): v is AvatarType => typeof v === "string" && Object.hasOwn(AVATAR_TYPES, v);

/**
 * The picture's type from its first bytes, or null when it is not one of the three. PNG: its
 * eight-byte signature. JPEG: FF D8 FF. WebP: "RIFF", four bytes of length, "WEBP", then a VP8
 * chunk. GIF, SVG, BMP, ICO, HEIC and everything else read as null.
 */
export function sniffAvatar(b: Uint8Array): AvatarType | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  // "RIFF"...."WEBPVP8" then " " (lossy), "L" (lossless) or "X" (extended).
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38) && [0x20, 0x4c, 0x58].includes(b[15])) return "image/webp";
  return null;
}

/** Why a file cannot be a profile picture, in plain words, or null when it can. */
export function avatarRefusal(data: Uint8Array): string | null {
  if (data.length === 0) return "Choose a picture first.";
  if (data.length > MAX_AVATAR_BYTES) return "The picture is larger than 2 MB. Choose a smaller one.";
  if (!sniffAvatar(data)) return "Use a PNG, JPEG or WebP picture. Other kinds of file, GIF and SVG included, are not taken.";
  return null;
}

/**
 * The address of a person's picture, or null when they have none (their initials show). The token
 * in it changes with every upload, so a replaced picture is fetched at once and the old address
 * can be cached. Only what is needed to show it is read here, never the storage key.
 */
export function avatarSrc(person: { id: string; avatarVersion?: string | null } | null | undefined): string | null {
  return person?.avatarVersion ? `/avatars/${person.id}?v=${encodeURIComponent(person.avatarVersion)}` : null;
}

/** The first letters of the first two words of a name, in capitals; "?" without a name. */
export function initialsOf(name: string | null | undefined): string {
  return (
    (name ?? "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => [...w][0]!.toUpperCase())
      .join("") || "?"
  );
}
