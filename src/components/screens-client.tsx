"use client";

// The interactive pieces of the list and form kits in screens.tsx. Every prop here is plain
// data or a server action, so server pages can render these directly.
import { Check, Copy, Search } from "lucide-react";
import Form from "next/form";
import { startTransition, useActionState, useEffect, useRef, useState, type ComponentProps, type ReactNode, type SubmitEventHandler } from "react";
import { CHANGED_FIELD, CHANGED_ONLY, differsFromDrawn } from "@/lib/changed-fields";
import type { FormState } from "@/lib/form";
import { cx } from "./ui";

/** Hidden inputs that carry the current list parameters into a GET form. Empty values are left out. */
function KeepInputs({ keep }: { keep?: Record<string, string | string[]> }) {
  if (!keep) return null;
  return (
    <>
      {Object.entries(keep).flatMap(([name, value]) =>
        (Array.isArray(value) ? value : [value]).filter((v) => v !== "").map((v, i) => <input key={`${name}-${i}`} type="hidden" name={name} value={v} />),
      )}
    </>
  );
}

/**
 * The list toolbar's search: a 25px magnifier that opens an inline search box. The magnifier is
 * the <summary> of a <details> and the box is a plain GET form beside it, so the search works
 * before the scripts have loaded and without them. It starts open when a search is applied;
 * Enter searches and Escape folds it away again.
 */
export function ToolbarSearch({ name = "q", value, label, keep }: { name?: string; value?: string; label: string; keep?: Record<string, string | string[]> }) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // Set by a click on the magnifier, so the box only takes focus when the person opened it.
  const focusNext = useRef(false);
  // Open on the first render when a search is applied. After that React leaves `open` to the
  // browser (the prop never changes), so clearing the search does not fold the box under the
  // person typing in it.
  const [startOpen] = useState(Boolean(value));
  // A search applied from elsewhere (a link, Back) is shown in the box without remounting it,
  // so the box keeps focus after Enter, and it opens the box.
  const shown = useRef(value ?? "");
  useEffect(() => {
    const next = value ?? "";
    if (shown.current === next) return;
    shown.current = next;
    if (input.current && input.current.value !== next) input.current.value = next;
    if (next && details.current && !details.current.open) details.current.open = true;
  }, [value]);
  return (
    <div className="inline-flex min-w-0 max-w-full items-center">
      <details
        ref={details}
        open={startOpen}
        className="peer"
        onToggle={(e) => {
          if (e.currentTarget.open && focusNext.current) input.current?.focus();
          focusNext.current = false;
        }}
      >
        <summary
          ref={summary}
          title={label}
          aria-label={label}
          className="inline-flex h-[1.6667rem] w-[1.6667rem] cursor-pointer list-none items-center justify-center rounded text-slate-600 hover:bg-slate-100 [details[open]>&]:text-indigo-600"
          onClick={() => {
            focusNext.current = !details.current?.open;
          }}
        >
          <Search className="h-4 w-4" aria-hidden />
        </summary>
      </details>
      {/* Shown while the magnifier's <details> is open (CSS only, so it also works without scripts). */}
      <Form action="" prefetch={false} className="ml-1 hidden min-w-0 items-center peer-open:flex">
        <KeepInputs keep={keep} />
        <input
          ref={input}
          type="search"
          name={name}
          defaultValue={value}
          aria-label={label}
          placeholder="Search"
          className="h-[1.6667rem] w-56 min-w-0 rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              if (details.current) details.current.open = false;
              summary.current?.focus();
            }
          }}
        />
      </Form>
    </div>
  );
}

/**
 * The bulk-action form of a list: an empty <form id={id}> that the toolbar's submit buttons
 * (name="op") and the row checkboxes join with form={id}, plus the result line. The ticks stay
 * when the action fails and clear when it succeeds. `confirm` maps an op to a question asked first.
 */
export function BulkForm({
  id,
  action,
  confirm,
}: {
  id: string;
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  confirm?: Record<string, string>;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction] = useActionState(async (prev: FormState, formData: FormData): Promise<FormState> => {
    const result = await action(prev, formData);
    if (result?.ok) {
      form.current?.reset();
      // Every box joined to the form goes back to its default, "Select all" included (it has no default tick).
      for (const el of form.current?.elements ?? []) if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = el.defaultChecked;
      // Done: close the toolbar menus that hold this form's controls (Share, Assign, ...).
      document.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((d) => {
        if (d.querySelector(`[form="${id}"]`)) d.open = false;
      });
    }
    return result;
  }, undefined);
  const onSubmit: SubmitEventHandler<HTMLFormElement> = (e) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const by = submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : undefined;
    const data = new FormData(e.currentTarget, by);
    // Nothing selected: no question, the action says to select something (as the reference alerts first).
    const question = by && data.getAll("ids").length ? confirm?.[by.value] : undefined;
    if (question && !window.confirm(question)) return;
    startTransition(() => formAction(data));
  };
  return (
    <>
      <form id={id} ref={form} action={formAction} onSubmit={onSubmit} />
      {state?.error ? (
        <p role="alert" className="px-4 py-2 text-[0.8667rem] text-red-600 md:px-6">
          {state.error}
        </p>
      ) : state?.ok && state.message ? (
        <p role="status" className="px-4 py-2 text-[0.8667rem] text-green-700 md:px-6">
          {state.message}
        </p>
      ) : null}
      {state?.notes?.length ? (
        <ul data-item="bulk-notes" className="list-disc space-y-0.5 px-4 pb-2 pl-9 text-[0.8667rem] text-amber-800 md:px-6 md:pl-11">
          {state.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * Hides the descendants marked data-reveal (a Save button, a reason field) until something
 * inside is changed, so editable values read as plain values until they are edited.
 */
export function RevealOnChange({
  children,
  className,
  track = false,
}: {
  children: ReactNode;
  className?: string;
  /** Phase 272: also name the fields changed, so the save sends only those (see TrackChanges). */
  track?: boolean;
}) {
  const [changed, setChanged] = useState(false);
  const tracked = useChangedFields();
  useLeaveQuestion(track && tracked.any);
  return (
    <div
      className={cx(className, !changed && "[&_[data-reveal]]:hidden")}
      onInput={() => setChanged(true)}
      onChange={(e) => {
        setChanged(true);
        if (track) tracked.onChange(e);
      }}
    >
      {track ? tracked.fields : null}
      {children}
    </div>
  );
}

/**
 * Phase 272: names each field inside that now differs from the value it was drawn with (one put
 * back is dropped again) in hidden "changed" fields, and marks the form as one that sends only
 * those. The save then leaves the other fields as they are now, rather than putting back values
 * this page drew before someone (or something else on the page) changed them.
 */
export function TrackChanges({ children, className }: { children: ReactNode; className?: string }) {
  const tracked = useChangedFields();
  return (
    <div className={className} onChange={tracked.onChange}>
      {tracked.fields}
      {children}
    </div>
  );
}

function useChangedFields() {
  const [names, setNames] = useState<string[]>([]);
  const onChange = (e: { target: EventTarget }) => {
    const el = e.target;
    if (!(el instanceof HTMLSelectElement || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    if (!el.name || el.type === "hidden") return;
    const name = el.name;
    const differs = differsFromDrawn(el);
    setNames((list) => (differs ? (list.includes(name) ? list : [...list, name]) : list.filter((n) => n !== name)));
  };
  const fields = (
    <>
      <input type="hidden" name={CHANGED_ONLY} value="1" />
      {names.map((n) => (
        <input key={n} type="hidden" name={CHANGED_FIELD} value={n} />
      ))}
    </>
  );
  return { onChange, fields, any: names.length > 0 };
}

/**
 * Phase 508: while `on`, a link to another page asks first (and closing the page has the browser ask):
 * a status changed in Properties without Update was lost without a word. The tabs of the same page
 * keep what was changed, so they do not ask.
 */
function useLeaveQuestion(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let leaving = false;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, window.location.href);
      if (to.origin !== window.location.origin || to.pathname === window.location.pathname || to.pathname.startsWith("/attachments/")) return;
      if (window.confirm("Your change in Properties is not saved yet.\n\nOK leaves this page without it. Cancel stays here, so you can press Update.")) leaving = true;
      else {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!leaving) e.preventDefault();
    };
    // Before the page's own handlers, which would already have started the navigation.
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [on]);
}

/** Keys that never pick an option themselves; any other key on the select may change it. */
const NOT_CHOOSING = new Set(["Enter", "Escape", "Tab", "Shift", "Control", "Alt", "Meta"]);

/**
 * A <select> that submits its form once the choice is made. A pick with the mouse or by touch
 * (or one made by a script) submits at once. A change made with the keyboard (arrows, Home,
 * End, type-ahead) waits for Enter or for focus to leave the select, so stepping through the
 * options does not reload the page at every step; Escape puts the applied choice back. A new
 * defaultValue (after the reload) is shown without remounting, so focus stays on the select.
 * Other props pass through.
 */
export function AutoSubmitSelect({ onChange, onKeyDown, onKeyUp, onPointerDown, onBlur, defaultValue, ...props }: Omit<ComponentProps<"select">, "ref">) {
  const select = useRef<HTMLSelectElement>(null);
  // True between a key going down on the select and coming up: a change then comes from the keyboard.
  const keyed = useRef(false);
  // A keyboard change not sent yet.
  const pending = useRef(false);
  const applied = typeof defaultValue === "string" || typeof defaultValue === "number" ? String(defaultValue) : undefined;
  const shown = useRef(applied);
  useEffect(() => {
    if (shown.current === applied) return;
    shown.current = applied;
    pending.current = false;
    if (select.current && applied !== undefined && select.current.value !== applied) select.current.value = applied;
  }, [applied]);
  const submit = (el: HTMLSelectElement) => {
    pending.current = false;
    el.form?.requestSubmit();
  };
  return (
    <select
      {...props}
      ref={select}
      defaultValue={defaultValue}
      onPointerDown={(e) => {
        onPointerDown?.(e);
        keyed.current = false;
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented) return;
        if (e.key === "Enter" && pending.current) {
          e.preventDefault();
          submit(e.currentTarget);
        } else if (e.key === "Escape" && pending.current) {
          // Back to the choice the page shows; the Escape stops here (an enclosing menu stays open).
          e.preventDefault();
          pending.current = false;
          if (shown.current !== undefined) e.currentTarget.value = shown.current;
        } else if (!NOT_CHOOSING.has(e.key)) {
          keyed.current = true;
        }
      }}
      onKeyUp={(e) => {
        onKeyUp?.(e);
        keyed.current = false;
      }}
      onChange={(e) => {
        onChange?.(e);
        const byKey = keyed.current;
        if (e.defaultPrevented) return;
        if (byKey) pending.current = true;
        else submit(e.currentTarget);
      }}
      onBlur={(e) => {
        onBlur?.(e);
        keyed.current = false;
        if (pending.current) submit(e.currentTarget);
      }}
    />
  );
}

/** Copies `text` to the clipboard; the icon turns into a tick for a moment afterwards. */
export function CopyButton({ text, label, className }: { text: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx("inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-indigo-700", className)}
      onClick={async () => {
        try {
          if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
          else copyWithSelection(text);
        } catch {
          copyWithSelection(text);
        }
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
    </button>
  );
}

/** The clipboard API needs a secure page; plain http on the local network falls back to this. */
function copyWithSelection(text: string) {
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.position = "fixed";
  box.style.opacity = "0";
  document.body.appendChild(box);
  box.select();
  try {
    document.execCommand("copy");
  } finally {
    box.remove();
  }
}

/**
 * FormScreen's "Select template" picker: a GET form that reloads the page with ?template= once
 * a template is chosen (see AutoSubmitSelect for when a keyboard choice is sent; a "Use
 * template" button stands in without scripts). The select is not remounted when the template
 * changes, so focus stays on it after the reload.
 */
export function FormTemplatePicker({
  options,
  current,
  keep,
  noneLabel,
}: {
  options: { id: string; name: string }[];
  current?: string;
  keep?: Record<string, string>;
  noneLabel?: string;
}) {
  if (!options.length) return null;
  return (
    <Form action="" prefetch={false} className="flex min-w-0 max-w-full items-center gap-2">
      <KeepInputs keep={keep} />
      <label htmlFor="form-template" className="shrink-0 text-[0.8667rem] text-sd-muted">
        Select template
      </label>
      <AutoSubmitSelect
        id="form-template"
        name="template"
        defaultValue={current ?? ""}
        className="h-[2rem] min-w-0 max-w-full rounded sm:min-w-56 border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text focus:border-indigo-500 focus:outline-none"
      >
        {noneLabel !== undefined ? (
          <option value="">{noneLabel}</option>
        ) : current ? null : (
          // Nothing chosen yet and no "none" choice: a placeholder, so the first template can be picked.
          <option value="" disabled>
            Choose a template
          </option>
        )}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </AutoSubmitSelect>
      <noscript>
        <button type="submit" className="inline-flex h-[2rem] items-center rounded border border-sd-input bg-white px-2.5 text-[0.8667rem] text-sd-text hover:bg-slate-50">
          Use template
        </button>
      </noscript>
    </Form>
  );
}
