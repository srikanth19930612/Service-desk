// Phase 374: the custom dashboard editor's widget rows, read from the posted form. Pure.
import { MAX_WIDGETS, OWNER_OF, parseInstances, type WidgetInstance } from "./instances";

/**
 * The widgets posted by the editor, in order: each row's id ("w"), widget ("key_<id>") and size
 * ("size_<id>"), changed by the button pressed (`op`): "up:<id>", "down:<id>", "remove:<id>", or
 * "add" with "add_key" and "add_size". `all(name)` gives every value posted under a name.
 */
export function widgetsFromForm(all: (name: string) => string[], op: string): { widgets: WidgetInstance[]; error?: "widget" | "full" } {
  const one = (name: string) => all(name)[0] ?? "";
  let rows = all("w").map((id) => ({ id, kind: "widget", key: one(`key_${id}`), size: one(`size_${id}`) || "half" }));
  const [verb, target] = op.split(":");
  const at = rows.findIndex((r) => r.id === target);
  if (verb === "remove" && at >= 0) rows = rows.filter((r) => r.id !== target);
  if ((verb === "up" && at > 0) || (verb === "down" && at >= 0 && at < rows.length - 1)) {
    const to = verb === "up" ? at - 1 : at + 1;
    [rows[at], rows[to]] = [rows[to], rows[at]];
  }
  if (verb === "add") {
    const key = one("add_key");
    if (!OWNER_OF.has(key)) return { widgets: parseInstances(rows), error: "widget" };
    if (parseInstances(rows).length >= MAX_WIDGETS) return { widgets: parseInstances(rows), error: "full" };
    rows.push({ id: "", kind: "widget", key, size: one("add_size") === "full" ? "full" : "half" });
  }
  return { widgets: parseInstances(rows) };
}
