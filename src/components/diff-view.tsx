import { collapseDiff, isUnchanged, lineDiff } from "@/lib/solutions/diff";

/** Line-by-line comparison of two plain texts. Text is shown as text, never as HTML. */
export function DiffView({ before, after, beforeLabel, afterLabel }: { before: string; after: string; beforeLabel: string; afterLabel: string }) {
  const lines = lineDiff(before, after);
  if (isUnchanged(lines)) return <p className="text-sm text-slate-500">The text is the same.</p>;
  const hunks = collapseDiff(lines);
  return (
    <div>
      <p className="mb-2 flex flex-wrap gap-4 text-xs text-slate-600">
        <span>
          <span className="mr-1 rounded bg-red-100 px-1 font-mono text-red-800">−</span>
          {beforeLabel}
        </span>
        <span>
          <span className="mr-1 rounded bg-green-100 px-1 font-mono text-green-800">+</span>
          {afterLabel}
        </span>
      </p>
      <div className="overflow-x-auto rounded-md border border-slate-200 font-mono text-xs leading-5">
        {hunks.map((h, i) =>
          h.kind === "skip" ? (
            <div key={i} className="bg-slate-50 px-3 py-0.5 text-slate-400">
              {h.count} unchanged {h.count === 1 ? "line" : "lines"}
            </div>
          ) : (
            h.lines.map((l, j) => (
              <div
                key={`${i}-${j}`}
                className={`px-3 whitespace-pre-wrap ${l.type === "add" ? "bg-green-50 text-green-900" : l.type === "del" ? "bg-red-50 text-red-900" : "text-slate-600"}`}
              >
                <span className="mr-2 select-none" aria-hidden="true">
                  {l.type === "add" ? "+" : l.type === "del" ? "−" : " "}
                </span>
                <span className="sr-only">{l.type === "add" ? "Added: " : l.type === "del" ? "Removed: " : ""}</span>
                {l.text || " "}
              </div>
            ))
          ),
        )}
      </div>
    </div>
  );
}

/** Title, keyword, topic and visibility changes in words, for the top of a comparison. */
export function MetaChanges({ changes }: { changes: string[] }) {
  if (!changes.length) return null;
  return (
    <ul className="mb-3 list-disc pl-5 text-sm text-slate-700">
      {changes.map((c) => (
        <li key={c}>{c}</li>
      ))}
    </ul>
  );
}
