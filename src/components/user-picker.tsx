"use client";

import { useEffect, useId, useRef, useState } from "react";

type Found = { id: string; name: string; email: string; department: string | null };

/** Searchable user picker; posts the chosen id in a hidden input named `name`. */
export function UserPicker({
  name,
  initial,
  label,
  requesters = false,
}: {
  name: string;
  initial?: { id: string; name: string; email: string } | null;
  label: string;
  /** A request's requester: technicians are left out when Request settings say so. */
  requesters?: boolean;
}) {
  const [chosen, setChosen] = useState(initial ?? null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (query.trim().length < 2) return;
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/users/search?q=${encodeURIComponent(query)}${requesters ? "&for=requester" : ""}`);
      if (res.ok) {
        setResults(await res.json());
        setOpen(true);
      }
    }, 250);
  }, [query, requesters]);

  return (
    <div className="relative mt-1">
      <input type="hidden" name={name} value={chosen?.id ?? ""} />
      {chosen ? (
        <div className="flex items-center justify-between rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
          <span>
            {chosen.name} <span className="text-slate-500">({chosen.email})</span>
          </span>
          <button type="button" onClick={() => setChosen(null)} className="text-xs text-indigo-700 hover:underline">
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            id={name}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={label}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (e.target.value.trim().length < 2) setResults([]);
            }}
            onFocus={() => results.length && setOpen(true)}
            placeholder="Type a name or email"
            autoComplete="off"
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
          {open && results.length > 0 ? (
            <ul id={listId} role="listbox" className="absolute z-40 mt-1.5 max-h-64 w-full overflow-auto rounded-[0.875rem] border border-sd-border bg-white p-1 shadow-pop">
              {results.map((u) => (
                <li key={u.id} role="option" aria-selected={false}>
                  <button
                    type="button"
                    onClick={() => {
                      setChosen(u);
                      setOpen(false);
                      setQuery("");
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
        </>
      )}
    </div>
  );
}
