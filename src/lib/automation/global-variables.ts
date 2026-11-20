// Phase 246: the reference's Global variables (Setup > Developer space): groups of named values, up
// to ten a group, such as API keys. Webhook actions use them as {{global.<group>.<name>}} in their
// URL, parameters and headers. Pure: the rules for names and the values a webhook is filled with.

/** Group and variable names: a letter, then letters, digits or underscores, so they read as placeholders. */
export const GLOBAL_NAME = /^[A-Za-z][A-Za-z0-9_]{0,49}$/;
export const MAX_GLOBAL_VARIABLES = 10;
const MAX_VALUE = 2000;
const NAME_RULE = "Start with a letter; then letters, digits or underscores (up to 50).";

export type GlobalVariable = { name: string; value: string };
export type GlobalGroupInput = { name: string; description: string; names: string[]; values: string[] };
export type GlobalGroup = { name: string; description: string | null; variables: GlobalVariable[] };

/** A group's placeholder for one variable. */
export const globalPlaceholder = (group: string, name: string) => `{{global.${group}.${name}}}`;

/**
 * A group as typed in the form: its name, description and rows of name and value. Blank rows are
 * dropped; a row needs both; names are unique in the group whatever their case. Errors are keyed by
 * field ("name", "variables").
 */
export function readGlobalGroup(input: GlobalGroupInput, takenNames: readonly string[] = []): { group: GlobalGroup } | { fieldErrors: Record<string, string[]> } {
  const errors: Record<string, string[]> = {};
  const name = input.name.trim();
  if (!GLOBAL_NAME.test(name)) errors.name = [name ? NAME_RULE : "Enter a name."];
  else if (takenNames.some((t) => t.toLowerCase() === name.toLowerCase())) errors.name = ["Another group has this name."];
  const description = input.description.trim().slice(0, 500) || null;
  const rows = input.names.map((n, i) => ({ name: (n ?? "").trim(), value: input.values[i] ?? "" })).filter((r) => r.name || r.value.trim());
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.name) problems.push("Every value needs a name.");
    else if (!GLOBAL_NAME.test(r.name)) problems.push(`"${r.name}": ${NAME_RULE}`);
    else if (seen.has(r.name.toLowerCase())) problems.push(`"${r.name}" is in the group twice.`);
    else if (!r.value.trim()) problems.push(`"${r.name}" needs a value.`);
    else if (r.value.length > MAX_VALUE) problems.push(`"${r.name}" is longer than ${MAX_VALUE} characters.`);
    seen.add(r.name.toLowerCase());
  }
  if (!rows.length) problems.push("Add at least one variable.");
  if (rows.length > MAX_GLOBAL_VARIABLES) problems.push(`A group holds at most ${MAX_GLOBAL_VARIABLES} variables.`);
  if (problems.length) errors.variables = [...new Set(problems)];
  if (Object.keys(errors).length) return { fieldErrors: errors };
  return { group: { name, description, variables: rows.map((r) => ({ name: r.name, value: r.value })) } };
}

/** The variables stored on a group (well-formed ones only). */
export function storedVariables(json: unknown): GlobalVariable[] {
  if (!Array.isArray(json)) return [];
  return json.filter((v): v is GlobalVariable => Boolean(v) && typeof v === "object" && typeof (v as GlobalVariable).name === "string" && typeof (v as GlobalVariable).value === "string");
}

/**
 * The placeholder values of every group's variables, opened with `open` ("global.<group>.<name>").
 * A value that cannot be opened is left out and named in `unreadable`.
 */
export function globalValues(groups: readonly { name: string; variables: unknown }[], open: (stored: string) => string) {
  const values: Record<string, string> = {};
  const unreadable: string[] = [];
  for (const g of groups) {
    for (const v of storedVariables(g.variables)) {
      const key = `global.${g.name}.${v.name}`;
      try {
        values[key] = open(v.value);
      } catch {
        unreadable.push(key);
      }
    }
  }
  return { values, unreadable };
}

/** The global placeholders a piece of text uses ("global.<group>.<name>"). */
export function globalKeysIn(text: string): string[] {
  return [...text.matchAll(/\{\{\s*(global\.[A-Za-z0-9_]+\.[A-Za-z0-9_]+)\s*\}\}/g)].map((m) => m[1]);
}
