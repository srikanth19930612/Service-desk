// Phase 253: the PII log's wording. Pure.

/** "A", "A and B", "A, B and C". */
export const listOf = (labels: readonly string[]) => (labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`);

type QuestionLike = { id: string; label: string; pii?: boolean };

/** What changed in a template's questions holding PII, as log lines (without the template's name). */
export function questionPiiChanges(before: readonly QuestionLike[], after: readonly QuestionLike[]) {
  const was = new Map(before.map((q) => [q.id, q]));
  const now = new Set(after.map((q) => q.id));
  const lines: string[] = [];
  for (const q of after) {
    const old = was.get(q.id);
    if (q.pii && !old?.pii) lines.push(`Question "${q.label}" marked as holding PII`);
    if (!q.pii && old?.pii) lines.push(`Question "${q.label}" no longer marked as holding PII`);
  }
  for (const q of before) if (q.pii && !now.has(q.id)) lines.push(`Question "${q.label}", marked as holding PII, removed`);
  return lines;
}
