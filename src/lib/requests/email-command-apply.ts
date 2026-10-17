// Looks up and applies email commands for a technician, with that technician's permissions.
// Runs in the worker (inbound mail), so it uses the user context, not the web session.
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { applyCustomValues, type CustomFieldDef } from "./custom-fields";
import { COMMAND_FIELDS, normaliseName, type EmailCommand } from "./email-commands";
import { patchPermissionError } from "./patch-permissions";
import { oneRequestWhere } from "./scope";
import { addComment, RequestError, updateRequest, type Actor } from "./service";

export type Skipped = { raw: string; reason: string };
/** `sources` maps each field (`cf.<key>` for additional fields) to the command text that set it. */
export type ResolvedCommands = { patch: Record<string, string>; custom: Record<string, string>; skipped: Skipped[]; sources: Record<string, string> };

type Named = { id: string; name: string };
const byName = (rows: Named[], value: string) => {
  const hits = rows.filter((r) => r.name.toLowerCase() === value.toLowerCase());
  return hits.length === 1 ? hits[0].id : hits.length > 1 ? "ambiguous" : null;
};

/** Turns field names and display values into ids. Anything that does not resolve is skipped with a reason. */
export async function resolveCommands(commands: EmailCommand[], current: { categoryId: string | null; subCategoryId: string | null } = { categoryId: null, subCategoryId: null }): Promise<ResolvedCommands> {
  const out: ResolvedCommands = { patch: {}, custom: {}, skipped: [], sources: {} };
  const defs: CustomFieldDef[] = await db.customField.findMany({ where: { isActive: true } });
  // Category first, so sub category and item are looked up under the chosen parent.
  const order = (c: EmailCommand) => ["category", "subcategory", "item"].indexOf(normaliseName(c.field)) + 1 || 9;
  for (const c of [...commands].sort((a, b) => order(a) - order(b))) {
    const skip = (reason: string) => out.skipped.push({ raw: c.raw, reason });
    if (!c.value) {
      skip("No value given.");
      continue;
    }
    const key = COMMAND_FIELDS[normaliseName(c.field)];
    if (key) {
      let id: string | null = null;
      const like = { equals: c.value, mode: "insensitive" as const };
      switch (key) {
        case "priorityId":
          id = byName(await db.priority.findMany({ where: { name: like } }), c.value);
          break;
        case "statusId":
          id = byName(await db.status.findMany({ where: { name: like } }), c.value);
          break;
        case "categoryId":
          id = byName(await db.category.findMany({ where: { name: like, isActive: true } }), c.value);
          break;
        case "subCategoryId": {
          const parent = out.patch.categoryId ?? current.categoryId;
          id = parent ? byName(await db.subCategory.findMany({ where: { name: like, categoryId: parent } }), c.value) : null;
          if (!parent) {
            skip("Set the category first.");
            continue;
          }
          break;
        }
        case "itemId": {
          const parent = out.patch.subCategoryId ?? current.subCategoryId;
          if (!parent) {
            skip("Set the sub category first.");
            continue;
          }
          id = byName(await db.item.findMany({ where: { name: like, subCategoryId: parent } }), c.value);
          break;
        }
        case "groupId":
          id = byName(await db.technicianGroup.findMany({ where: { name: like } }), c.value);
          break;
        case "technicianId": {
          const tech = await db.user.findMany({
            where: { userType: "TECHNICIAN", isActive: true, OR: [{ email: { equals: c.value, mode: "insensitive" } }, { name: like }] },
            select: { id: true, name: true, email: true },
          });
          id = tech.length === 1 ? tech[0].id : tech.length > 1 ? "ambiguous" : null;
          break;
        }
        case "levelId":
          id = byName(await db.level.findMany({ where: { name: like } }), c.value);
          break;
        case "impactId":
          id = byName(await db.impact.findMany({ where: { name: like } }), c.value);
          break;
        case "urgencyId":
          id = byName(await db.urgency.findMany({ where: { name: like } }), c.value);
          break;
        case "modeId":
          id = byName(await db.mode.findMany({ where: { name: like } }), c.value);
          break;
        case "requestTypeId":
          id = byName(await db.requestType.findMany({ where: { name: like } }), c.value);
          break;
        case "siteId":
          id = byName(await db.site.findMany({ where: { name: like } }), c.value);
          break;
      }
      if (id === "ambiguous") skip(`More than one ${c.field.toLowerCase()} is called "${c.value}".`);
      else if (!id) skip(`No ${c.field.toLowerCase()} called "${c.value}".`);
      else {
        out.patch[key] = id;
        out.sources[key] = c.raw;
      }
      continue;
    }
    // Additional fields by key or label.
    const name = normaliseName(c.field.replace(/^cf\./i, ""));
    const def = defs.find((d) => normaliseName(d.key) === name || normaliseName(d.label) === name);
    if (!def) {
      skip("Unknown field.");
      continue;
    }
    // Pick-list values may be written as their label.
    const options = Array.isArray(def.options) ? (def.options as { key: string; label: string }[]) : [];
    const value = options.find((o) => o.label.toLowerCase() === c.value.toLowerCase())?.key ?? c.value;
    const check = applyCustomValues([def], { [def.key]: def.type === "MULTI_SELECT" ? value.split(/\s*,\s*/) : value }, { audience: "system" });
    const error = Object.values(check.errors)[0]?.[0];
    if (error) skip(error);
    else {
      out.custom[def.key] = value;
      out.sources[`cf.${def.key}`] = c.raw;
    }
  }
  return out;
}

/**
 * Applies resolved commands to an existing request as the technician. Changes the sender may
 * not make (scope, assigning, closing) are skipped, as is everything when the service refuses
 * the change. Returns what was skipped.
 */
export async function applyCommandsToRequest(requestId: string, resolved: ResolvedCommands, user: CurrentUser, actor: Actor): Promise<Skipped[]> {
  const skipped = [...resolved.skipped];
  const patch: Record<string, string> = { ...resolved.patch };
  const raw = (keys: string[]) => keys.map((k) => resolved.sources[k] ?? resolved.sources[`cf.${k}`] ?? k).join(" ");
  const where = oneRequestWhere(user, "edit", requestId);
  if (!where || !(await db.request.findFirst({ where, select: { id: true } }))) {
    const all = Object.keys(patch).concat(Object.keys(resolved.custom));
    if (all.length) skipped.push({ raw: raw(all), reason: "You cannot edit this request." });
    return skipped;
  }
  const assigning = Object.fromEntries(Object.entries(patch).filter(([k]) => k === "technicianId" || k === "groupId"));
  if (Object.keys(assigning).length) {
    const denied = await patchPermissionError(user, requestId, assigning);
    if (denied) {
      skipped.push({ raw: raw(Object.keys(assigning)), reason: denied });
      delete patch.technicianId;
      delete patch.groupId;
    }
  }
  if (patch.statusId) {
    const denied = await patchPermissionError(user, requestId, { statusId: patch.statusId });
    if (denied) {
      skipped.push({ raw: raw(["statusId"]), reason: denied });
      delete patch.statusId;
    }
  }
  if (Object.keys(patch).length === 0 && Object.keys(resolved.custom).length === 0) return skipped;
  try {
    await updateRequest(
      requestId,
      { ...patch, ...(Object.keys(resolved.custom).length ? { customFields: resolved.custom } : {}) },
      actor,
      { reason: "Email command", audience: "system" },
    );
  } catch (err) {
    if (!(err instanceof RequestError)) throw err;
    const details = Object.values(err.fieldErrors ?? {}).flat().filter(Boolean);
    skipped.push({ raw: raw(Object.keys(patch).concat(Object.keys(resolved.custom))), reason: [err.message, ...details].join(" ") });
  }
  return skipped;
}

/** Fields a technician may set when the email raises a new request. */
export function allowedOnCreate(resolved: ResolvedCommands, user: CurrentUser) {
  const patch = { ...resolved.patch };
  const raw = (keys: string[]) => keys.filter((k) => resolved.sources[k]).map((k) => resolved.sources[k]).join(" ");
  const skipped: Skipped[] = [];
  if ((patch.technicianId || patch.groupId) && !scopeFor(user.grants, "requests", "assign")) {
    skipped.push({ raw: raw(["technicianId", "groupId"]), reason: "You do not have permission to assign requests." });
    delete patch.technicianId;
    delete patch.groupId;
  }
  // A new request always starts open; status commands only apply to replies.
  if (patch.statusId) {
    skipped.push({ raw: raw(["statusId"]), reason: "Status can only be changed on an existing request." });
    delete patch.statusId;
  }
  return { patch, skipped };
}

/** Lists skipped commands in an internal note so the technician can see what did not apply. */
export async function noteSkipped(requestId: string, skipped: Skipped[], actor: Actor) {
  if (!skipped.length) return;
  const lines = skipped.map((s) => `- ${s.raw}: ${s.reason}`);
  await addComment(requestId, { kind: "NOTE", isPublic: false, body: `Some email commands were not applied:\n${lines.join("\n")}` }, actor);
}
