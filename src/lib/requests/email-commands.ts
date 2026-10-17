// Email commands: `@@Field=Value@@` pairs in an email body that set request fields.
// Pure parsing here; looking values up and applying them lives in the inbound mail code.

export type EmailCommand = { field: string; value: string; raw: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Field names people may write, normalised (case, spaces, dashes and underscores ignored). */
export const COMMAND_FIELDS: Record<string, string> = {
  priority: "priorityId",
  status: "statusId",
  category: "categoryId",
  subcategory: "subCategoryId",
  item: "itemId",
  group: "groupId",
  technician: "technicianId",
  level: "levelId",
  impact: "impactId",
  urgency: "urgencyId",
  mode: "modeId",
  requesttype: "requestTypeId",
  site: "siteId",
};

export const normaliseName = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, "");

/**
 * Finds commands when the subject carries the marker. Returns null when it does not, so the
 * email is handled as plain text. Command text is removed from the body and the marker from
 * the subject, so neither ends up in the request.
 */
export function parseEmailCommands(subject: string, body: string, options: { marker: string; delimiter: string }) {
  if (!options.marker || !subject.includes(options.marker)) return null;
  const d = escape(options.delimiter);
  const pattern = new RegExp(`${d}\\s*([^=\\r\\n]{1,60}?)\\s*=\\s*([^\\r\\n]{0,500}?)\\s*${d}`, "g");
  const commands: EmailCommand[] = [];
  const lines: string[] = [];
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    let found = false;
    const rest = line.replace(pattern, (raw, field: string, value: string) => {
      found = true;
      commands.push({ field: field.trim(), value: value.trim(), raw: raw.trim() });
      return "";
    });
    // A line that only held commands disappears; text around a command stays.
    if (!found || rest.trim()) lines.push(found ? rest.trim() : line);
  }
  // At most 30 commands, so a crafted email cannot make us do unbounded lookups.
  return {
    commands: commands.slice(0, 30),
    ignoredCount: Math.max(0, commands.length - 30),
    subject: subject.split(options.marker).join(" ").replace(/\s+/g, " ").trim(),
    body: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  };
}
