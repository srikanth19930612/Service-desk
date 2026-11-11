// CMDB baselines, the pure part: what a baseline keeps of a CI, and the differences between
// two captures of it (or a capture and the CI as it is now). No database access.
import { formatCustomValue, type CustomFieldDef, type CustomValue } from "@/lib/requests/custom-fields";

/** One field as captured: `raw` is compared, `text` is shown. */
export type SnapField = { key: string; label: string; section: string; raw: string; text: string };
/** One relationship as captured, read from the CI's side ("runs on", "hosts"). */
export type SnapRel = { key: string; typeId: string; label: string; otherId: string; otherName: string };
export type Snapshot = { fields: SnapField[]; relationships: SnapRel[] };

/** The section of the fields every CI has, as the reference heads them. */
export const GENERAL_SECTION = "CMDB";
export const MAX_BASELINE_CIS = 1000;
/** Relationships kept per CI; a CI with more keeps the first, by type and other CI. */
export const MAX_BASELINE_RELATIONSHIPS = 300;

type Named = { id: string; name: string } | null;

/** What a capture needs to know about a CI. */
export type CiForSnapshot = {
  name: string;
  description: string | null;
  ciType: { id: string; name: string };
  state: { id: string; name: string };
  owner: Named;
  managedBy: Named;
  site: Named;
  asset: { id: string; tag: string } | null;
  customFields: unknown;
};

/** An additional field with the CI type it belongs to (its section). */
export type SnapFieldDef = Pick<CustomFieldDef, "key" | "label" | "type" | "options"> & { ciTypeId: string | null };

const ref = (key: string, label: string, v: Named): SnapField => ({ key, label, section: GENERAL_SECTION, raw: v?.id ?? "", text: v?.name ?? "" });

/**
 * The fields a baseline keeps: the general ones, then the additional fields of the CI's type
 * and the types above it (`defs`, already in that order), each under its type's name.
 */
export function snapshotFields(ci: CiForSnapshot, defs: SnapFieldDef[], typeNames: Map<string, string>): SnapField[] {
  const values = ci.customFields && typeof ci.customFields === "object" && !Array.isArray(ci.customFields) ? (ci.customFields as Record<string, CustomValue>) : {};
  const out: SnapField[] = [
    { key: "name", label: "Name", section: GENERAL_SECTION, raw: ci.name, text: ci.name },
    { key: "ciType", label: "CI type", section: GENERAL_SECTION, raw: ci.ciType.id, text: ci.ciType.name },
    { key: "state", label: "State", section: GENERAL_SECTION, raw: ci.state.id, text: ci.state.name },
    { key: "description", label: "Description", section: GENERAL_SECTION, raw: ci.description ?? "", text: ci.description ?? "" },
    ref("owner", "Owned by", ci.owner),
    ref("managedBy", "Managed by", ci.managedBy),
    ref("site", "Site", ci.site),
    { key: "asset", label: "Asset", section: GENERAL_SECTION, raw: ci.asset?.id ?? "", text: ci.asset?.tag ?? "" },
  ];
  for (const def of defs) {
    const value = values[def.key];
    const empty = value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);
    out.push({
      key: `cf.${def.key}`,
      label: def.label,
      section: (def.ciTypeId && typeNames.get(def.ciTypeId)) || ci.ciType.name,
      raw: empty ? "" : JSON.stringify(value),
      text: empty ? "" : formatCustomValue(def, value),
    });
  }
  return out;
}

/** A relationship's key: the same relationship read from the same CI always gets the same one. */
export const relKey = (typeId: string, direction: "out" | "in", otherId: string) => `${typeId}:${direction}:${otherId}`;

/** The CI's relationships as captured, sorted by label and other CI, at most MAX_BASELINE_RELATIONSHIPS. */
export function snapshotRelationships(
  ciId: string,
  rels: { fromId: string; toId: string; typeId: string; type: { name: string; inverseName: string }; from: { name: string }; to: { name: string } }[],
): SnapRel[] {
  const out: SnapRel[] = [];
  for (const r of rels) {
    if (r.fromId === ciId) out.push({ key: relKey(r.typeId, "out", r.toId), typeId: r.typeId, label: r.type.name, otherId: r.toId, otherName: r.to.name });
    if (r.toId === ciId) out.push({ key: relKey(r.typeId, "in", r.fromId), typeId: r.typeId, label: r.type.inverseName, otherId: r.fromId, otherName: r.from.name });
  }
  const seen = new Set<string>();
  return out
    .filter((r) => !seen.has(r.key) && seen.add(r.key))
    .sort((a, b) => a.label.localeCompare(b.label) || a.otherName.localeCompare(b.otherName) || a.key.localeCompare(b.key))
    .slice(0, MAX_BASELINE_RELATIONSHIPS);
}

const isText = (v: unknown): v is string => typeof v === "string";

/** Stored fields, dropping anything malformed. */
export function readFields(json: unknown): SnapField[] {
  if (!Array.isArray(json)) return [];
  return json.filter((f): f is SnapField => !!f && typeof f === "object" && isText(f.key) && isText(f.label) && isText(f.section) && isText(f.raw) && isText(f.text));
}

/** Stored relationships, dropping anything malformed. */
export function readRelationships(json: unknown): SnapRel[] {
  if (!Array.isArray(json)) return [];
  return json.filter((r): r is SnapRel => !!r && typeof r === "object" && isText(r.key) && isText(r.typeId) && isText(r.label) && isText(r.otherId) && isText(r.otherName));
}

export type FieldRow = { key: string; label: string; section: string; before: string; after: string; changed: boolean };

/**
 * The fields side by side, in sections. Fields follow the later capture's order; a field only
 * the earlier one had (its type changed, say) comes after, in its own section.
 */
export function compareFields(before: SnapField[], after: SnapField[]): FieldRow[] {
  const b = new Map(before.map((f) => [f.key, f]));
  const a = new Map(after.map((f) => [f.key, f]));
  const keys = [...after.map((f) => f.key), ...before.map((f) => f.key).filter((k) => !a.has(k))];
  const rows = keys.map((key) => {
    const x = b.get(key);
    const y = a.get(key);
    const meta = y ?? x!;
    return { key, label: meta.label, section: meta.section, before: x?.text ?? "", after: y?.text ?? "", changed: (x?.raw ?? "") !== (y?.raw ?? "") };
  });
  // Keep each section together, sections in the order they first appear.
  const order = [...new Set(rows.map((r) => r.section))];
  return order.flatMap((s) => rows.filter((r) => r.section === s));
}

/** Relationships the later capture has and the earlier did not (added), and the reverse. */
export function compareRelationships(before: SnapRel[], after: SnapRel[]) {
  const b = new Set(before.map((r) => r.key));
  const a = new Set(after.map((r) => r.key));
  return { added: after.filter((r) => !b.has(r.key)), removed: before.filter((r) => !a.has(r.key)) };
}

/** How much one CI changed between two captures. */
export function changeCount(before: Snapshot, after: Snapshot) {
  const { added, removed } = compareRelationships(before.relationships, after.relationships);
  return { fields: compareFields(before.fields, after.fields).filter((r) => r.changed).length, added: added.length, removed: removed.length };
}

/** A CI type and every type under it, however deep; a loop in the parents stops it. */
export function typeAndBelow(types: { id: string; parentId: string | null }[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const t of types) if (t.parentId) children.set(t.parentId, [...(children.get(t.parentId) ?? []), t.id]);
  const out = [rootId];
  const seen = new Set(out);
  for (let i = 0; i < out.length; i++) {
    for (const c of children.get(out[i]) ?? []) {
      if (!seen.has(c)) {
        seen.add(c);
        out.push(c);
      }
    }
  }
  return out;
}

/** A CI type and the types above it, nearest first; a loop in the parents stops it. */
export function typeAndAbove(types: Map<string, { parentId: string | null }>, id: string): string[] {
  const out: string[] = [];
  for (let cursor: string | null = id; cursor && !out.includes(cursor) && out.length < 20; cursor = types.get(cursor)?.parentId ?? null) out.push(cursor);
  return out;
}

/** One block of a configuration: a CI type (with the types under it) and optional limits. */
export type BaselineCondition = { ciTypeId: string; stateId?: string; siteId?: string; nameContains?: string };

/** A block in words: "Computer and the types under it, state Operational, name contains web". */
export function describeCondition(c: BaselineCondition, names: { types: Map<string, string>; states: Map<string, string>; sites: Map<string, string> }) {
  return [
    `${names.types.get(c.ciTypeId) ?? "A deleted CI type"} and the types under it`,
    c.stateId ? `state ${names.states.get(c.stateId) ?? "(deleted state)"}` : "",
    c.siteId ? `site ${names.sites.get(c.siteId) ?? "(deleted site)"}` : "",
    c.nameContains ? `name contains “${c.nameContains}”` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

export type CapturedCi = { ciId: string; name: string; typeName: string } & Snapshot;

/** Two baselines of one configuration, CI by CI: which joined, which left, which changed. */
export function compareBaselines(before: CapturedCi[], after: CapturedCi[]) {
  const b = new Map(before.map((c) => [c.ciId, c]));
  const a = new Map(after.map((c) => [c.ciId, c]));
  const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);
  const changed: { ci: CapturedCi; fields: number; added: number; removed: number }[] = [];
  let unchanged = 0;
  for (const ci of after) {
    const old = b.get(ci.ciId);
    if (!old) continue;
    const n = changeCount(old, ci);
    if (n.fields || n.added || n.removed) changed.push({ ci, ...n });
    else unchanged++;
  }
  return {
    added: after.filter((c) => !b.has(c.ciId)).sort(byName),
    removed: before.filter((c) => !a.has(c.ciId)).sort(byName),
    changed: changed.sort((x, y) => byName(x.ci, y.ci)),
    unchanged,
  };
}
