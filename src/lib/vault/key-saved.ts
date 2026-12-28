// Phase 512: whether someone has said the vault key is kept away from the server too. Without a copy
// a lost server takes every password with it, so the people who manage Passwords are asked, once.
import "server-only";
import { audit } from "@/lib/audit";
import { getSetting, saveSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { vaultKeyId } from "./box";

export type KeySaved = { saved: boolean; by: string; at: string };

/** Said for the key in use now: after a change of key it is asked again. */
export async function keySavedState(): Promise<KeySaved> {
  const s = await getSetting("vaultKeySaved");
  const id = vaultKeyId();
  if (!id || s.keyId !== id) return { saved: false, by: "", at: "" };
  return { saved: true, by: s.byName, at: s.at ? formatDateTime(new Date(s.at)) : "" };
}

export async function confirmKeySaved(actor: { id: string; name: string }): Promise<void> {
  const keyId = vaultKeyId();
  if (!keyId) return;
  await saveSetting("vaultKeySaved", { keyId, at: new Date().toISOString(), byName: actor.name.slice(0, 200) });
  await audit({ actorId: actor.id, action: "vault.key_copy_confirmed", entityType: "Setting.vaultKeySaved", entityId: keyId });
}
