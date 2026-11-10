"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";

type Person = { id: string; name: string };

/**
 * The composer's message box. While "Add a note" is chosen, typing @ suggests the
 * technicians who may see the request; picking one writes @[Name] and sends their id with
 * the note (the server checks both before anyone is mentioned).
 */
export function MentionBody({ people }: { people: Person[] }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<Person[]>([]);
  const matches = query === null ? [] : people.filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 6);

  /** The @word being typed before the caret, when the note box is in note mode. */
  const look = () => {
    const el = box.current;
    if (!el) return;
    const kind = (el.form?.elements.namedItem("kind") as HTMLInputElement | null)?.value;
    // Names have spaces, so the query runs to the caret on the same line; no match closes the list.
    const m = kind === "NOTE" ? /(?:^|\s)@([^\n@[\]]{0,40})$/.exec(el.value.slice(0, el.selectionStart)) : null;
    setQuery(m ? m[1] : null);
    setActive(0);
  };

  const pick = (p: Person) => {
    const el = box.current;
    if (!el) return;
    const before = el.value.slice(0, el.selectionStart);
    const at = before.lastIndexOf("@");
    const token = `@[${p.name}] `;
    el.value = before.slice(0, at) + token + el.value.slice(el.selectionStart);
    const caret = at + token.length;
    el.setSelectionRange(caret, caret);
    el.focus();
    setPicked((list) => (list.some((x) => x.id === p.id) ? list : [...list, p]));
    setQuery(null);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!matches.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === "Escape") {
      setQuery(null);
    }
  };

  return (
    <div className="relative">
      <textarea
        ref={box}
        id="body"
        name="body"
        rows={5}
        onInput={look}
        onClick={look}
        onKeyDown={onKey}
        aria-autocomplete="list"
        aria-controls={matches.length ? listId : undefined}
        aria-activedescendant={matches.length ? `${listId}-${active}` : undefined}
        className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      {matches.length ? (
        <ul id={listId} role="listbox" aria-label="People to mention" className="absolute z-30 mt-1 w-64 rounded border border-sd-border bg-white py-1 text-sm shadow-lg">
          {matches.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              className={i === active ? "cursor-pointer bg-indigo-50 px-3 py-1.5" : "cursor-pointer px-3 py-1.5 hover:bg-slate-50"}
            >
              {p.name}
            </li>
          ))}
        </ul>
      ) : null}
      {picked.map((p) => (
        <input key={p.id} type="hidden" name="mentionIds" value={p.id} />
      ))}
      <p className="mt-1 text-xs text-slate-500">In a note, type @ to mention a technician.</p>
    </div>
  );
}
