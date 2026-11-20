// Phase 246: Global variables in the database. Values are sealed whenever SETTINGS_SECRET_KEY is set,
// as webhook header values are, and opened only to fill a webhook or to show an admin.
import { db } from "@/lib/db";
import { canSealSecrets, openSecret, sealSecret } from "@/lib/secret-box";
import { globalValues, storedVariables, type GlobalGroup, type GlobalVariable } from "./global-variables";

const SEALED = "v1:";

/** A value as stored: sealed when the server has a settings key. */
export const sealGlobalValue = (value: string) => (value && canSealSecrets() && !value.startsWith(SEALED) ? sealSecret(value) : value);

/** A stored value as typed; throws when it is sealed and cannot be opened. */
export const openGlobalValue = (stored: string) => (stored.startsWith(SEALED) ? openSecret(stored) : stored);

/** Every group, by name, with its values opened for an admin (one that cannot be opened shows empty). */
export async function globalGroupsForAdmin() {
  const rows = await db.globalVariableGroup.findMany({ orderBy: { name: "asc" } });
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    variables: storedVariables(g.variables).map((v): GlobalVariable & { unreadable: boolean } => {
      try {
        return { name: v.name, value: openGlobalValue(v.value), unreadable: false };
      } catch {
        return { name: v.name, value: "", unreadable: true };
      }
    }),
  }));
}

/** Saves a group (new without an id), its values sealed. */
export async function saveGlobalGroup(id: string | null, group: GlobalGroup) {
  const data = { name: group.name, description: group.description, variables: group.variables.map((v) => ({ name: v.name, value: sealGlobalValue(v.value) })) };
  return id ? db.globalVariableGroup.update({ where: { id }, data }) : db.globalVariableGroup.create({ data });
}

/** The values webhooks are filled with ("global.<group>.<name>"), and the ones that cannot be opened. */
export async function loadGlobalValues() {
  const groups = await db.globalVariableGroup.findMany({ select: { name: true, variables: true } });
  return globalValues(groups, openGlobalValue);
}
