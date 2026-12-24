// Phase 431: which key sealed what. A change of the vault key is done in steps (the new key in
// VAULT_KEY, the old one in VAULT_KEY_PREVIOUS, then everything sealed again), and this is how the
// desk knows where that stands. It reads only the start of each sealed value, the part that names
// the key; it opens nothing.
import { db } from "@/lib/db";
import { previousVaultKeyId, vaultKeyId, vaultReady } from "./box";

export type VaultKeyState = {
  /** The short name of the key in use. */
  keyId: string;
  /** The short name of the previous key the server still holds, or null. */
  previousId: string | null;
  /** Every kept value: each version of each password, and each login's notes. */
  total: number;
  /** Sealed with the key in use. */
  current: number;
  /** Sealed with the previous key the server holds: readable, and waiting to be sealed again. */
  previous: number;
  /**
   * Written before values named their key. Nothing here can tell which key sealed them, and so whether a key the
   * server holds opens them: only sealing again finds out (it names the key in what it can open, and counts the rest).
   */
  older: number;
  /** Name a key this server does not hold, or are not sealed values at all: nobody can read these here. */
  unreadable: number;
  /** The short names of the keys the unreadable values ask for ("?" for a value that names none). */
  missingKeys: string[];
  /** The last "seal again" done with the key in use, and how many values it could not open; null: none yet. */
  lastSeal: { at: Date; unreadable: number } | null;
};

/** What one count of sealed values, by the key each names ("" for none named, "?" for not a sealed value), adds up to. Pure. */
export function keyStateOf(counts: { key: string; n: number }[], keyId: string, previousId: string | null, lastSeal: VaultKeyState["lastSeal"] = null): VaultKeyState {
  const state: VaultKeyState = { keyId, previousId, total: 0, current: 0, previous: 0, older: 0, unreadable: 0, missingKeys: [], lastSeal };
  for (const { key, n } of counts) {
    state.total += n;
    if (key === keyId) state.current += n;
    else if (previousId && key === previousId) state.previous += n;
    else if (key === "") state.older += n;
    else {
      state.unreadable += n;
      if (!state.missingKeys.includes(key)) state.missingKeys.push(key);
    }
  }
  state.missingKeys.sort();
  return state;
}

/** Whether anything is left for "seal again" to do. Pure. */
export const resealNeeded = (s: Pick<VaultKeyState, "previous" | "older">) => s.previous + s.older > 0;

/**
 * Whether the last "seal again" left behind values it could not open: the keys this server holds did not seal them.
 * A later run that opens them all clears this. Pure.
 */
export const sealFailed = (s: Pick<VaultKeyState, "previous" | "older" | "lastSeal">) => (resealNeeded(s) ? (s.lastSeal?.unreadable ?? 0) : 0);

/**
 * Whether the previous key can be taken out of the server's configuration: nothing names it, and nothing is left
 * that names no key (such a value may need it). Pure.
 */
export function previousKeyFree(s: VaultKeyState): { free: true } | { free: false; why: string } {
  if (!s.previousId) return { free: false, why: "No previous key is set: there is nothing to remove." };
  if (s.previous + s.older > 0) {
    return { free: false, why: `${s.previous + s.older} kept ${s.previous + s.older === 1 ? "value still needs" : "values still need"} sealing again (Passwords > Vault key). Until then the previous key may be the only one that opens them.` };
  }
  return { free: true };
}

/** Where the vault's keys stand, or null while the vault is off. */
export async function vaultKeyState(): Promise<VaultKeyState | null> {
  if (!vaultReady()) return null;
  const keyId = vaultKeyId()!;
  let previousId: string | null = null;
  try {
    previousId = previousVaultKeyId();
  } catch {
    // A malformed previous key stops the server at start (env-check); here it simply opens nothing.
  }
  const rows = await db.$queryRaw<{ key: string; n: number }[]>`
    SELECT key, sum(n)::int AS n FROM (
      SELECT CASE WHEN sealed LIKE 'vk1:%' THEN '' WHEN sealed ~ '^vk2:[0-9a-f]{8}:' THEN substr(sealed, 5, 8) ELSE '?' END AS key, count(*) AS n
        FROM "CredentialSecret" GROUP BY 1
      UNION ALL
      SELECT CASE WHEN "notesSealed" LIKE 'vk1:%' THEN '' WHEN "notesSealed" ~ '^vk2:[0-9a-f]{8}:' THEN substr("notesSealed", 5, 8) ELSE '?' END AS key, count(*) AS n
        FROM "Credential" WHERE "notesSealed" IS NOT NULL GROUP BY 1
    ) AS parts GROUP BY key`;
  const last = await db.auditLog.findFirst({ where: { action: "vault.resealed", entityType: "Vault" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, changes: true } });
  const said = (last?.changes ?? {}) as { keyId?: unknown; unreadable?: unknown };
  const lastSeal = last && said.keyId === keyId ? { at: last.createdAt, unreadable: typeof said.unreadable === "number" ? said.unreadable : 0 } : null;
  return keyStateOf(rows, keyId, previousId, lastSeal);
}
