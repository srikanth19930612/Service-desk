"use client";

import { useEffect, useState } from "react";

type Hit = { ref: string; number: number; title: string; snippet: string };

/**
 * Watches the input with id `inputId` and suggests matching knowledge base articles,
 * so requesters can often help themselves before submitting.
 */
export function SolutionSuggestions({ inputId, linkBase }: { inputId: string; linkBase: string }) {
  const [hits, setHits] = useState<Hit[]>([]);

  useEffect(() => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const run = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = input.value.trim();
        if (q.length < 3) return setHits([]);
        controller?.abort();
        controller = new AbortController();
        try {
          const res = await fetch(`/api/solutions/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal });
          if (res.ok) setHits(await res.json());
        } catch {
          // Aborted or offline: keep the previous suggestions.
        }
      }, 400);
    };
    input.addEventListener("input", run);
    run();
    return () => {
      input.removeEventListener("input", run);
      clearTimeout(timer);
      controller?.abort();
    };
  }, [inputId]);

  if (hits.length === 0) return null;
  return (
    <aside aria-live="polite" className="rounded-lg border border-sky-200 bg-sky-50 p-4">
      <p className="text-sm font-medium text-sky-900">These articles might solve it:</p>
      <ul className="mt-2 space-y-2">
        {hits.map((h) => (
          <li key={h.number} className="text-sm">
            <a href={`${linkBase}/${h.number}`} target="_blank" rel="noopener" className="font-medium text-indigo-700 hover:underline">
              {h.title}
            </a>
            <p className="line-clamp-2 text-slate-600">{h.snippet}</p>
          </li>
        ))}
      </ul>
    </aside>
  );
}
