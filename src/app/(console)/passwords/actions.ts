"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { db } from "@/lib/db";
import { parseForm, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";
import { MAX_NOTES_LENGTH, MAX_PASSWORD_LENGTH } from "@/lib/vault/kinds";
import { changePassword, createCredential, lockVault, resealVault, reveal, setArchived, setNotes, unlockVault, updateCredential, VaultError } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";

const zOptionalInt = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? Number(v) : null))
  .refine((v) => v === null || Number.isInteger(v), { error: "A whole number." });

const DetailsSchema = z.object({
  systemName: zText(200),
  kind: zText(40),
  customerId: zOptionalId,
  siteId: zOptionalId,
  assetTag: zOptionalText(100),
  hostname: zOptionalText(255),
  address: zOptionalText(255),
  port: zOptionalInt,
  username: zOptionalText(200),
  rotateEveryDays: zOptionalInt,
});

/** Server actions are open to any signed-in browser: what arrives as a login's id is checked to be one. */
const isId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{1,40}$/.test(id);
const GONE = "This login no longer exists.";

/** A refusal from the vault as the form shows it. Anything else is a real fault and is thrown. */
function refused(err: unknown): FormState {
  if (err instanceof VaultError) return { error: err.message, fieldErrors: err.fieldErrors };
  throw err;
}

/** Opens the vault for this session with a code from the person's authenticator app. */
export async function unlockAction(_: FormState, formData: FormData): Promise<FormState> {
  const { actor } = await requireVault("view");
  const result = await unlockVault(actor, String(formData.get("code") ?? "").slice(0, 40));
  if (!result.ok) return { error: result.error };
  revalidatePath("/passwords", "layout");
  revalidatePath("/admin/password-manager", "layout");
  return { ok: true, message: "The vault is open." };
}

export async function lockAction(): Promise<FormState> {
  const { actor } = await requireVault("view");
  await lockVault(actor);
  revalidatePath("/passwords", "layout");
  revalidatePath("/admin/password-manager", "layout");
  return undefined;
}

/** Adds a login (id null) or changes its plain details. The password and the notes have their own actions. */
export async function saveCredentialAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const { actor, scope, siteIds } = await requireVault("edit");
  if (id !== null && !isId(id)) return { error: GONE };
  const parsed = parseForm(DetailsSchema, formData);
  if (!parsed.ok) return parsed.state;
  // The asset is named by its tag, as people know it.
  const { assetTag, ...details } = parsed.data;
  // Someone limited to their sites finds only the assets there; any other tag reads as unknown.
  const asset = assetTag ? await db.asset.findFirst({ where: { tag: { equals: assetTag, mode: "insensitive" }, ...(siteIds ? { siteId: { in: [...siteIds] } } : {}) }, select: { id: true } }) : null;
  if (assetTag && !asset) return { error: "Check the highlighted fields.", fieldErrors: { assetTag: ["No asset has this tag."] } };
  const data = { ...details, assetId: asset?.id ?? null };
  // Phase 512: a new one stands at a site. The older ones without a site stay as they are.
  if (!id && !data.siteId) return { error: "Check the highlighted fields.", fieldErrors: { siteId: ["Choose the site it is at."] } };
  let savedId = id;
  try {
    if (id) await updateCredential(actor, id, data, scope);
    else {
      // Not through the schema: a password keeps its spaces, and is never echoed back in an error.
      const password = String(formData.get("password") ?? "").slice(0, MAX_PASSWORD_LENGTH + 1);
      const notes = String(formData.get("notes") ?? "").slice(0, MAX_NOTES_LENGTH + 1);
      savedId = (await createCredential(actor, { ...data, password, notes }, siteIds)).id;
    }
  } catch (err) {
    return refused(err);
  }
  revalidatePath("/passwords", "layout");
  // Back to the list it now stands in, ready for the next one.
  if (!id) redirect(`/passwords?site=${data.siteId ?? (data.customerId ? `customer-${data.customerId}` : "none")}&added=${savedId}`);
  return { ok: true, message: "Saved." };
}

export async function changePasswordAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const { actor, scope } = await requireVault("edit");
  if (!isId(id)) return { error: GONE };
  try {
    await changePassword(actor, id, String(formData.get("password") ?? "").slice(0, MAX_PASSWORD_LENGTH + 1), scope);
  } catch (err) {
    return refused(err);
  }
  revalidatePath("/passwords", "layout");
  return { ok: true, message: "The password is changed. The one before is kept under Previous passwords." };
}

/** The notes travel in a form, like a password: a plain argument would be printed by the development server's request log. */
export async function saveNotesAction(id: string, formData: FormData): Promise<FormState> {
  const { actor, scope } = await requireVault("edit");
  if (!isId(id) || !(formData instanceof FormData)) return { error: GONE };
  try {
    await setNotes(actor, id, String(formData.get("notes") ?? "").slice(0, MAX_NOTES_LENGTH + 1), scope);
  } catch (err) {
    return refused(err);
  }
  revalidatePath(`/passwords/${id}`);
  return { ok: true, message: "Notes saved." };
}

export async function archiveAction(id: string, archived: boolean): Promise<FormState> {
  const { actor, scope } = await requireVault("edit");
  if (!isId(id)) return { error: GONE };
  try {
    await setArchived(actor, id, archived === true, scope);
  } catch (err) {
    return refused(err);
  }
  revalidatePath("/passwords", "layout");
  return undefined;
}

export type RevealResult = { ok: true; value: string } | { ok: false; error: string; locked?: boolean };

/**
 * Hands one kept password (or a login's notes) to the page of the person who asked, and writes
 * down that it was shown or copied. What comes in is checked as if anyone could have sent it.
 */
export async function revealAction(id: string, what: "password" | "notes", version: number | null, how: "SHOWN" | "COPIED"): Promise<RevealResult> {
  const { actor, scope } = await requireVault("reveal");
  if (!isId(id)) return { ok: false, error: GONE };
  if (what !== "password" && what !== "notes") return { ok: false, error: "Nothing to show." };
  if (version !== null && (!Number.isInteger(version) || version < 1 || version > 1_000_000)) return { ok: false, error: "That earlier password is no longer kept." };
  try {
    const value = await reveal(actor, id, what === "notes" ? { what } : { what, version: version ?? undefined }, how === "COPIED" ? "COPIED" : "SHOWN", scope);
    return { ok: true, value };
  } catch (err) {
    if (err instanceof VaultError) return { ok: false, error: err.message, locked: err.reason === "locked" || err.reason === "refused" };
    throw err;
  }
}

/**
 * Phase 431: seals with the key in use everything another key sealed, the middle step of a change of key. For
 * someone whose right reaches every login, with the vault unlocked. It shows no password and changes none.
 */
export async function resealAction(): Promise<FormState> {
  const { actor, siteIds } = await requireVault("edit");
  if (siteIds !== null) return { error: "Only someone who may change every login can do this." };
  try {
    const done = await resealVault(actor);
    revalidatePath("/passwords/key");
    const said = [`${done.resealed} ${done.resealed === 1 ? "value is" : "values are"} now sealed with the key in use.`];
    if (done.changedMeanwhile) said.push(`${done.changedMeanwhile} changed while this ran and ${done.changedMeanwhile === 1 ? "was" : "were"} left alone: press the button again.`);
    if (done.unreadable) said.push(`${done.unreadable} could not be opened with any key this server holds and ${done.unreadable === 1 ? "was" : "were"} left as ${done.unreadable === 1 ? "it was" : "they were"}.`);
    return done.unreadable ? { error: said.join(" ") } : { ok: true, message: said.join(" ") };
  } catch (err) {
    return refused(err);
  }
}
