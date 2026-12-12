"use client";

import { useEffect, useId, useRef, useState } from "react";

type Person = { id: string; name: string; email: string; department?: string | null };

/**
 * Searchable picker for several people: each chosen person posts a hidden input named `name`
 * (read with formData.getAll). Searches every active person, so a large organisation is never cut
 * off the way a fixed list of the first few hundred names would be.
 */
export function MultiUserPicker({ name, label, initial = [] }: { name: string; label: string; initial?: Person[] }) {
  const [chosen, setChosen] = useState<Person[]>(initial);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (query.trim().length < 2) return;
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(query)}`);
      if (res.ok) {
        setResults(await res.json());
        setOpen(true);
      }
    }, 250);
  }, [query]);

  const offered = results.filter((r) => !chosen.some((c) => c.id === r.id));

  return (
    <div className="relative mt-1 space-y-1.5">
      {chosen.map((p) => (
        <input key={p.id} type="hidden" name={name} value={p.id} />
      ))}
      {chosen.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Chosen people">
          {chosen.map((p) => (
            <li key={p.id} className="flex items-center gap-1 rounded-full border border-sd-border bg-slate-50 py-0.5 pl-2.5 pr-1 text-[0.8667rem]">
              <span title={p.email}>{p.name}</span>
              <button
                type="button"
                onClick={() => setChosen((list) => list.filter((c) => c.id !== p.id))}
                className="rounded-full px-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                aria-label={`Remove ${p.name}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        id={name}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim().length < 2) {
            setResults([]);
            setOpen(false);
          }
        }}
        onFocus={() => offered.length && setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Type a name or email"
        autoComplete="off"
        className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
      />
      {open && offered.length > 0 ? (
        <ul id={listId} role="listbox" className="absolute z-40 mt-1.5 max-h-64 w-full overflow-auto rounded-[0.875rem] border border-sd-border bg-white p-1 shadow-pop">
          {offered.map((u) => (
            <li key={u.id} role="option" aria-selected={false}>
              <button
                type="button"
                onClick={() => {
                  setChosen((list) => [...list, u]);
                  setOpen(false);
                  setQuery("");
                  setResults([]);
                }}
                className="block w-full px-3 py-2 text-left text-sm hover:bg-indigo-50"
              >
                {u.name} <span className="text-slate-500">{u.email}</span>
                {u.department ? <span className="text-xs text-slate-400"> · {u.department}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
