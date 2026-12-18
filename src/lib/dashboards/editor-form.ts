// Phase 374: the custom dashboard editor's rows, read from the posted form. Pure.
// Phase 375: links, notes and groups of built-in widgets. Phase 378: a widget's chart ("chart_<id>").
// Phase 380: saved reports ("report_<id>"; added with "add-report", "add_report", "add_report_size").
import { MAX_GROUP, MAX_REPORTS, MAX_WIDGETS, OWNER_OF, parseInstances, REPORT_ID, safeUrl, type Instance } from "./instances";

export type EditorError = "widget" | "full" | "url" | "text" | "group-full" | "bad-url" | "bad-text" | "report" | "reports-full" | "report-unavailable";

/**
 * The widgets posted by the editor, in order, changed by the button pressed (`op`). `all(name)`
 * gives every value posted under a name.
 *
 * Each row posts its id ("w") and, by id, its kind ("kind_<id>", a built-in widget when absent),
 * size ("size_<id>"), widget ("key_<id>"), title ("title_<id>"), address ("url_<id>") or text
 * ("text_<id>"); a group posts its widgets' ids ("c_<id>"), each with "key_<child id>".
 *
 * Buttons: "up:<id>", "down:<id>", "remove:<id>"; "add" (a built-in widget: "add_key",
 * "add_size"); "add-url" ("new_url_title", "new_url"); "add-text" ("new_text_title",
 * "new_text"); "add-group" ("new_group_title" and its first widget "new_group_key");
 * "add-child:<group id>" ("child_<group id>"); "remove-child:<group id>:<child id>".
 *
 * `keepStored`: a link's address or a note's text was made invalid in place; the caller keeps the
 * stored widgets rather than lose that widget.
 */
export function widgetsFromForm(all: (name: string) => string[], op: string): { widgets: Instance[]; error?: EditorError; keepStored?: boolean } {
  const one = (name: string) => all(name)[0] ?? "";
  let rows: Record<string, unknown>[] = all("w").map((id) => ({
    id,
    kind: one(`kind_${id}`) || "widget",
    key: one(`key_${id}`),
    size: one(`size_${id}`) || "half",
    chart: one(`chart_${id}`),
    title: one(`title_${id}`),
    url: one(`url_${id}`),
    text: one(`text_${id}`),
    reportId: one(`report_${id}`),
    children: all(`c_${id}`).map((cid) => ({ id: cid, kind: "widget", key: one(`key_${cid}`), chart: one(`chart_${cid}`) })),
  }));
  // A link whose address was made unsafe, or a note whose text was emptied, would be dropped:
  // nothing of the widgets is saved then, and the editor says which.
  for (const r of rows) {
    if (r.kind === "url" && !safeUrl(r.url)) return { widgets: parseInstances(rows), error: "bad-url", keepStored: true };
    if (r.kind === "text" && !String(r.text).trim()) return { widgets: parseInstances(rows), error: "bad-text", keepStored: true };
  }
  const [verb, target, child] = op.split(":");
  const at = rows.findIndex((r) => r.id === target);
  const done = (error?: EditorError) => ({ widgets: parseInstances(rows), ...(error ? { error } : {}) });
  const room = () => parseInstances(rows).length < MAX_WIDGETS;

  switch (verb) {
    case "remove":
      if (at >= 0) rows = rows.filter((r) => r.id !== target);
      return done();
    case "up":
    case "down": {
      const to = verb === "up" ? at - 1 : at + 1;
      if (at >= 0 && to >= 0 && to < rows.length) [rows[at], rows[to]] = [rows[to], rows[at]];
      return done();
    }
    case "add": {
      const key = one("add_key");
      if (!OWNER_OF.has(key)) return done("widget");
      if (!room()) return done("full");
      // Phase 390: any of the four widths; parseInstances keeps it to those the widget may take.
      rows.push({ kind: "widget", key, size: one("add_size") || "half" });
      return done();
    }
    case "add-url": {
      const url = safeUrl(one("new_url"));
      if (!url) return done("url");
      if (!room()) return done("full");
      rows.push({ kind: "url", title: one("new_url_title"), url, size: "half" });
      return done();
    }
    case "add-text": {
      if (!one("new_text").trim()) return done("text");
      if (!room()) return done("full");
      rows.push({ kind: "text", title: one("new_text_title"), text: one("new_text"), size: "half" });
      return done();
    }
    case "add-report": {
      const reportId = one("add_report");
      if (!REPORT_ID.test(reportId)) return done("report");
      if (parseInstances(rows).filter((r) => r.kind === "report").length >= MAX_REPORTS) return done("reports-full");
      if (!room()) return done("full");
      rows.push({ kind: "report", reportId, size: one("add_report_size") || "half" });
      return done();
    }
    case "add-group": {
      const key = one("new_group_key");
      if (!OWNER_OF.has(key)) return done("widget");
      if (!room()) return done("full");
      rows.push({ kind: "group", title: one("new_group_title"), children: [{ kind: "widget", key }], size: "half" });
      return done();
    }
    case "add-child": {
      const key = one(`child_${target}`);
      const group = rows[at];
      if (!group || group.kind !== "group") return done();
      if (!OWNER_OF.has(key)) return done("widget");
      const children = group.children as Record<string, unknown>[];
      if (children.length >= MAX_GROUP) return done("group-full");
      group.children = [...children, { kind: "widget", key }];
      return done();
    }
    case "remove-child": {
      const group = rows[at];
      // A group left without widgets goes (parseInstances drops it).
      if (group && group.kind === "group") group.children = (group.children as Record<string, unknown>[]).filter((c) => c.id !== child);
      return done();
    }
    default:
      return done();
  }
}
