"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export type PickedCi = { id: string; name: string; type: string };

/**
 * Searchable CI picker (CIs the person can see). Posts each chosen id in a hidden input
 * named `name`; with `multiple`, several, shown as chips. `linkable` leaves out CIs at end
 * of life, `exclude` any given ids.
 */
export function CiPicker({
  name,
  label,
  id,
  multiple = false,
  initial = [],
  linkable = false,
  exclude = [],
  invalid = false,
}: {
  name: string;
  label: string;
  id?: string;
  multiple?: boolean;
  initial?: PickedCi[];
  linkable?: boolean;
  exclude?: string[];
  invalid?: boolean;
}) {
  const [chosen, setChosen] = useState<PickedCi[]>(initial);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedCi[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputId = id ?? `${listId}-input`;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shown = results.filter((r) => !chosen.some((c) => c.id === r.id) && !exclude.includes(r.id));

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (!query.trim()) return;
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/cmdb/search?q=${encodeURIComponent(query.trim())}${linkable ? "&linkable=1" : ""}`);
      if (res.ok) {
        setResults(await res.json());
        setActive(0);
        setOpen(true);
      }
    }, 200);
  }, [query, linkable]);

  const pick = (c: PickedCi) => {
    setChosen(multiple ? [...chosen, c] : [c]);
    setQuery("");
    setResults([]);
    setOpen(false);
  };

  const input = (
    <input
      id={inputId}
      role="combobox"
      aria-expanded={open && shown.length > 0}
      aria-controls={listId}
      aria-autocomplete="list"
      aria-activedescendant={open && shown[active] ? `${listId}-${shown[active].id}` : undefined}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={query}
      onChange={(e) => {
        setQuery(e.target.value);
        if (!e.target.value.trim()) {
          setResults([]);
          setOpen(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" && shown.length) {
          e.preventDefault();
          setOpen(true);
          setActive((a) => Math.min(a + 1, shown.length - 1));
        } else if (e.key === "ArrowUp" && shown.length) {
          e.preventDefault();
          setActive((a) => Math.max(a - 1, 0));
        } else if (e.key === "Enter" && open && shown[active]) {
          e.preventDefault();
          pick(shown[active]);
        } else if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
      }}
      onFocus={() => shown.length && setOpen(true)}
      onBlur={() => setTimeout(() => setOpen(false), 150)}
      placeholder="Type part of a CI name"
      autoComplete="off"
      className="block h-[2rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200"
    />
  );

  return (
    <div className="relative mt-1">
      {chosen.map((c) => (
        <input key={c.id} type="hidden" name={name} value={c.id} />
      ))}
      {!multiple && chosen[0] ? (
        <div className="flex items-center justify-between gap-2 rounded border border-sd-input bg-white px-2 py-1.5 text-[0.8667rem]">
          <span>
            {chosen[0].name} <span className="text-sd-muted">({chosen[0].type})</span>
          </span>
          <button type="button" onClick={() => setChosen([])} className="text-xs text-indigo-700 hover:underline">
            Change
          </button>
        </div>
      ) : (
        <>
          {multiple && chosen.length ? (
            <ul aria-label={`Chosen: ${label}`} className="mb-1.5 flex flex-wrap gap-1.5">
              {chosen.map((c) => (
                <li key={c.id} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 py-0.5 pl-2.5 pr-1 text-[0.8125rem] text-indigo-800">
                  {c.name}
                  <button type="button" onClick={() => setChosen(chosen.filter((x) => x.id !== c.id))} aria-label={`Remove ${c.name}`} className="rounded-full p-0.5 hover:bg-indigo-100">
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {input}
          {open && shown.length > 0 ? (
            <ul id={listId} role="listbox" aria-label={label} className="absolute z-50 mt-1.5 max-h-64 w-full overflow-auto rounded-[0.875rem] border border-sd-border bg-white p-1 shadow-pop">
              {shown.map((c, i) => (
                <li
                  key={c.id}
                  id={`${listId}-${c.id}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(c)}
                  className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[0.8125rem] ${i === active ? "bg-indigo-50 text-indigo-800" : "text-sd-text hover:bg-slate-100"}`}
                >
                  {c.name} <span className="text-sd-muted">· {c.type}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </div>
  );
}
