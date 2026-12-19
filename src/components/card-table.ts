// Phase 393: what a list's table needs to show each row as a card on a phone. The rows stay the same
// elements (so the ticks, links and forms keep working); globals.css (.sd-cards) lays them out, and
// these give it the column names, as custom properties, and the place of the title.
import { isValidElement, type CSSProperties, type ReactNode } from "react";

/** The most columns the styles know (.sd-cards in globals.css). */
export const CARD_COLUMNS = 48;

/** A head's words; nothing for one only a screen reader hears, a tick box or an empty one. */
export function headText(head: ReactNode): string {
  if (typeof head === "string" || typeof head === "number") return String(head).trim();
  if (Array.isArray(head)) return head.map(headText).filter(Boolean).join(" ");
  if (!isValidElement(head)) return "";
  const p = head.props as { children?: ReactNode; className?: string; label?: unknown; href?: unknown };
  if (p.className?.split(/\s+/).includes("sr-only")) return "";
  // A head that sorts the list (SortHead) has its words in `label`; a tick box's label is its name only.
  if (typeof p.label === "string") return p.href !== undefined ? p.label : "";
  return headText(p.children);
}

const TITLES = new Set(["subject", "title", "name"]);
const NUMBERS = /(^|\s)(id|#|number|no\.?|code|tag|ref|reference)$/i;

/** The column that names the row: Subject, Title or Name, else the first that is not a number or a code. */
export function titleColumn(labels: string[]): number {
  const named = labels.findIndex((l) => TITLES.has(l.toLowerCase()));
  if (named >= 0) return named;
  const first = labels.findIndex((l) => l && !NUMBERS.test(l));
  return first >= 0 ? first : labels.findIndex(Boolean);
}

const cssText = (s: string) => `"${s.replace(/["\\]/g, "\\$&").replace(/\s+/g, " ")}"`;

/** The attributes of a table whose rows become cards on a phone. */
export function cardTable(head: ReactNode[]): { style: CSSProperties; "data-title": number } {
  const labels = head.map(headText);
  const title = titleColumn(labels);
  const style: Record<string, string> = {};
  // The number before the title and the title itself need no name beside them.
  labels.forEach((label, i) => {
    if (label && i > title && i < CARD_COLUMNS) style[`--c${i + 1}`] = cssText(label);
  });
  return { style: style as CSSProperties, "data-title": title + 1 };
}

const DASHES = new Set(["", "—", "-", "–"]);

/** True for a cell that holds only a dash or nothing: a card leaves it out. */
export function blankCell(children: ReactNode): boolean {
  if (children === null || children === undefined || typeof children === "boolean") return true;
  if (typeof children === "string") return DASHES.has(children.trim());
  if (isValidElement(children) && typeof children.type === "string") {
    const inner = (children.props as { children?: ReactNode }).children;
    return typeof inner === "string" && DASHES.has(inner.trim()) && inner.trim() !== "";
  }
  return false;
}
