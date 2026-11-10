// Line diff for comparing versions of a solution. Pure: no database, no React.

export type DiffLine = { type: "same" | "add" | "del"; text: string };

/** Above this many cells the LCS table is skipped and the middle shows as replaced. */
const MAX_CELLS = 4_000_000;

const splitLines = (s: string) => (s === "" ? [] : s.replace(/\r\n?/g, "\n").split("\n"));

/** Lines of `before` and `after` as kept, removed and added lines (longest common subsequence). */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  // Common start and end need no table.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head: DiffLine[] = a.slice(0, start).map((text) => ({ type: "same", text }));
  const tail: DiffLine[] = a.slice(endA).map((text) => ({ type: "same", text }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  const n = midA.length;
  const m = midB.length;
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    return [...head, ...midA.map((text): DiffLine => ({ type: "del", text })), ...midB.map((text): DiffLine => ({ type: "add", text })), ...tail];
  }
  // lcs[i][j] = length of the LCS of midA[i..] and midB[j..].
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = midA[i] === midB[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }
  const mid: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      mid.push({ type: "same", text: midA[i] });
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) {
      mid.push({ type: "del", text: midA[i++] });
    } else {
      mid.push({ type: "add", text: midB[j++] });
    }
  }
  while (i < n) mid.push({ type: "del", text: midA[i++] });
  while (j < m) mid.push({ type: "add", text: midB[j++] });
  return [...head, ...mid, ...tail];
}

export type DiffHunk = { kind: "lines"; lines: DiffLine[] } | { kind: "skip"; count: number };

/** Groups a diff for display: unchanged runs longer than 2 × context collapse to "n lines unchanged". */
export function collapseDiff(lines: DiffLine[], context = 2): DiffHunk[] {
  const out: DiffHunk[] = [];
  let buffer: DiffLine[] = [];
  const flush = () => {
    if (buffer.length) out.push({ kind: "lines", lines: buffer });
    buffer = [];
  };
  let k = 0;
  while (k < lines.length) {
    if (lines[k].type !== "same") {
      buffer.push(lines[k++]);
      continue;
    }
    let end = k;
    while (end < lines.length && lines[end].type === "same") end++;
    const run = lines.slice(k, end);
    const keepBefore = k === 0 ? 0 : context;
    const keepAfter = end === lines.length ? 0 : context;
    if (run.length > keepBefore + keepAfter) {
      buffer.push(...run.slice(0, keepBefore));
      flush();
      out.push({ kind: "skip", count: run.length - keepBefore - keepAfter });
      buffer.push(...run.slice(run.length - keepAfter));
    } else {
      buffer.push(...run);
    }
    k = end;
  }
  flush();
  return out;
}

/** True when nothing changed. */
export const isUnchanged = (lines: DiffLine[]) => lines.every((l) => l.type === "same");
