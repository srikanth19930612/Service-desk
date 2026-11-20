// Phase 272: a form that sends only the fields the person changed. The page names each field that
// now differs from the value it was drawn with in a hidden "changed" field (one put back is dropped
// again); the save leaves every other field as it is now. A page drawn before someone else changed
// the record then no longer puts their changes back with values it never showed as edited.

/** The hidden field naming one changed field; one per field. */
export const CHANGED_FIELD = "changed";
/** Marks a form that names its changed fields: the fields it does not name are left alone. */
export const CHANGED_ONLY = "changedOnly";

type OptionLike = { value: string; selected: boolean; defaultSelected: boolean };
/** What a form field shows now against what it was drawn with (an input, a textarea or a select). */
export type FieldLike = {
  type: string;
  value: string;
  defaultValue?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  options?: ArrayLike<OptionLike>;
};

/** True when the field no longer holds the value (or choice) it was drawn with. */
export function differsFromDrawn(field: FieldLike): boolean {
  if (field.type === "select-one" || field.type === "select-multiple") {
    const options = Array.from(field.options ?? []);
    let drawn = options.filter((o) => o.defaultSelected);
    if (field.type === "select-one") {
      // Nothing drawn as chosen: a single select shows its first option; of several, the last wins.
      if (!drawn.length && options.length) drawn = [options[0]];
      else if (drawn.length > 1) drawn = [drawn[drawn.length - 1]];
    }
    const key = (list: OptionLike[]) => list.map((o) => o.value).join("\n");
    return key(drawn) !== key(options.filter((o) => o.selected));
  }
  if (field.type === "checkbox" || field.type === "radio") return Boolean(field.checked) !== Boolean(field.defaultChecked);
  return field.value !== (field.defaultValue ?? "");
}

/** The names the form says were changed. */
export function changedNames(raw: Record<string, unknown>): Set<string> {
  const value = raw[CHANGED_FIELD];
  return new Set((Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === "string" && v !== ""));
}
