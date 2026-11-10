// Reading pick-list options and making keys for additional fields (request and record fields).
import { KEY_PATTERN, type CustomOption } from "./custom-fields";

export const fieldSlug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 40);

/**
 * One option per line, "key: Label". Lines without a key get one made from the label, and
 * existing keys are kept so renaming a label never changes stored values.
 */
export function readOptions(text: string, existing: CustomOption[]): { options: CustomOption[]; error?: string } {
  const options: CustomOption[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([a-z][a-z0-9_]*)\s*:\s*(.+)$/.exec(line);
    const label = (m ? m[2] : line).trim();
    const key = m ? m[1] : (existing.find((o) => o.label === label)?.key ?? fieldSlug(label));
    if (!KEY_PATTERN.test(key)) return { options, error: `Cannot make a key for "${line}". Write it as key: Label.` };
    if (options.some((o) => o.key === key)) return { options, error: `The key "${key}" is used twice.` };
    options.push({ key, label: label.slice(0, 120) });
  }
  if (options.length > 100) return { options, error: "Up to 100 options." };
  return { options };
}
