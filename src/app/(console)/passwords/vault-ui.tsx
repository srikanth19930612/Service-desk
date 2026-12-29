"use client";

// Phase 422: the vault's moving parts in the browser. A password reaches this file only as the
// answer to a click on Show or Copy; it is kept in memory for half a minute and nowhere else.
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Button, Input } from "@/components/ui";
import { generatePassword, GENERATOR_DEFAULTS, GENERATOR_MAX, GENERATOR_MIN } from "@/lib/vault/generator";
import { UNLOCK_HOURS } from "@/lib/vault/kinds";
import { lockAction, revealAction, saveNotesAction, unlockAction } from "./actions";

/** How long a shown password stays on the screen. */
const SHOWN_SECONDS = 30;
const DOTS = "••••••••";

/**
 * The state above every page of Passwords: the code box while locked, the time left while open.
 * `appReady`: whether the person has set up a phone app; without one there is no code to type, so
 * the bar says how to get one instead. `time`: when it closes, as this person reads times.
 * `forAccess`: over a page that gives access, which wants a code typed just now even while
 * Passwords are open; `until` is then how long that code still counts.
 */
export function UnlockBar({ until, time, appReady = true, forAccess = false }: { until: string | null; time: string; appReady?: boolean; forAccess?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // When the unlock runs out the page says so by itself.
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => router.refresh(), Math.max(1000, new Date(until).getTime() - Date.now() + 500));
    return () => clearTimeout(timer);
  }, [until, router]);

  if (until && forAccess) {
    return (
      <p data-vault="fresh" className="mb-3 text-[0.8125rem] text-sd-muted">
        You can give and change access until <time dateTime={until}>{time}</time>. After that it asks for a new code.
      </p>
    );
  }
  if (until) {
    return (
      <div data-vault="open" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-sd-muted">
        <span>
          Open until <time dateTime={until}>{time}</time>. Each password you show or copy goes to the audit log.
        </span>
        <button type="button" disabled={pending} onClick={() => start(async () => void (await lockAction()))} className="rounded font-semibold text-indigo-700 hover:underline disabled:opacity-60">
          Lock now
        </button>
      </div>
    );
  }
  if (!appReady) {
    return (
      <div data-vault="no-app" className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-[0.8125rem] text-amber-900">
        <p>
          <strong className="font-semibold">Set up your phone app once.</strong> Passwords open with a 6-digit code from an authenticator app on your phone, such as Microsoft Authenticator. The check Microsoft makes when you sign in there does not count here: this service desk needs an entry of its own in the app.{" "}
          <Link href="/account#two-factor" className="font-semibold underline">
            Set it up in My account
          </Link>
          , then sign out and in again.
        </p>
      </div>
    );
  }
  return (
    <div data-vault="locked" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900">
      <p className="min-w-0 flex-1 basis-72">
        {forAccess ? (
          <>
            <strong className="font-semibold">Giving access needs a new code.</strong> Type the 6-digit code from your phone app.
          </>
        ) : (
          <>
            <strong className="font-semibold">Passwords are locked.</strong> Type the 6-digit code from your phone app. It opens them for {UNLOCK_HOURS} hours, so once a working day is enough.
          </>
        )}
      </p>
      <ActionForm action={unlockAction} submitLabel={forAccess ? "Confirm" : "Unlock"} className="flex flex-wrap items-center gap-2">
        <Input name="code" aria-label="Code from your phone app" inputMode="numeric" autoComplete="one-time-code" maxLength={12} placeholder="123456" className="!mt-0 !w-36" />
      </ActionForm>
    </div>
  );
}

/** Dots, with Show and Copy. Each press asks the server, which writes it down. */
/** `inRow`: in a list row a password that is shown takes a line of its own over the buttons, so the row does not grow wider. */
export function SecretButtons({ id, version = null, canReveal, unlocked, name, inRow = false }: { id: string; version?: number | null; canReveal: boolean; unlocked: boolean; name: string; inRow?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), SHOWN_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [value]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  if (!canReveal) return <span className="text-sd-muted">{DOTS}</span>;
  const button = inRow ? "!h-8 !px-2.5" : undefined;
  const open = (how: "SHOWN" | "COPIED") =>
    start(async () => {
      const result = await revealAction(id, "password", version, how);
      if (!result.ok) {
        setValue(null);
        setNote(result.error);
        if (result.locked) router.refresh();
        return;
      }
      if (how === "SHOWN") {
        setValue(result.value);
        setNote(null);
        return;
      }
      try {
        await navigator.clipboard.writeText(result.value);
        setNote("Copied.");
      } catch {
        // The browser would not copy: show it, so it can be copied by hand.
        setValue(result.value);
        setNote("Your browser did not allow the copy: select it and copy it by hand.");
      }
    });
  return (
    <span className={`inline-flex flex-wrap items-center ${inRow ? "w-52 gap-1.5" : "gap-2"}`} data-secret={id}>
      <code data-secret-value className={`max-w-[22rem] whitespace-normal break-all rounded bg-slate-100 px-2 py-1 font-mono text-[0.8125rem] text-sd-title ${inRow && value !== null ? "w-full" : ""}`}>
        {value ?? DOTS}
      </code>
      {value === null ? (
        <Button type="button" variant="secondary" className={button} disabled={pending || !unlocked} aria-label={`Show the password of ${name}`} onClick={() => open("SHOWN")}>
          Show
        </Button>
      ) : (
        <Button type="button" variant="secondary" className={button} aria-label={`Hide the password of ${name}`} onClick={() => setValue(null)}>
          Hide
        </Button>
      )}
      <Button type="button" variant="secondary" className={button} disabled={pending || !unlocked} aria-label={`Copy the password of ${name}`} onClick={() => open("COPIED")}>
        Copy
      </Button>
      {note ? (
        <span role="status" className="text-xs text-sd-muted">
          {note}
        </span>
      ) : null}
    </span>
  );
}

/** A password box with Show and Generate. The value leaves the browser only when the form is saved. */
export function PasswordInput({ name = "password", id = name }: { name?: string; /** When a page has more than one. */ id?: string }) {
  const [value, setValue] = useState("");
  const [visible, setVisible] = useState(false);
  const [length, setLength] = useState(GENERATOR_DEFAULTS.length);
  const [symbols, setSymbols] = useState(true);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {/* A text box drawn as dots, not a password box: the browser's own password manager must not
            offer to keep a customer's firewall password, outside the vault and its log. */}
        <Input
          id={id}
          name={name}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
          className={`min-w-0 flex-1 font-mono ${visible ? "" : "[-webkit-text-security:disc]"}`}
        />
        <Button type="button" variant="secondary" onClick={() => setVisible((v) => !v)}>
          {visible ? "Hide" : "Show"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setValue(generatePassword({ length, symbols }, (v) => crypto.getRandomValues(v)));
            setVisible(true);
          }}
        >
          Generate
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-sd-muted">
        <label className="flex items-center gap-1.5">
          Length
          <input
            type="number"
            min={GENERATOR_MIN}
            max={GENERATOR_MAX}
            value={length}
            onChange={(e) => setLength(Number(e.target.value) || GENERATOR_DEFAULTS.length)}
            aria-label="Length of a generated password"
            className="h-7 w-16 rounded border border-sd-input px-1.5 text-sd-title"
          />
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={symbols} onChange={(e) => setSymbols(e.target.checked)} className="h-3.5 w-3.5" />
          Symbols
        </label>
        <span>A generated password avoids look-alike characters (0 and O, 1 and l).</span>
      </div>
    </div>
  );
}

/** A login's notes: sealed like the password, shown on a press, changed by those who may. */
export function NotesPanel({ id, hasNotes, canReveal, canEdit, until }: { id: string; hasNotes: boolean; canReveal: boolean; canEdit: boolean; until: string | null }) {
  const router = useRouter();
  const unlocked = !!until;
  // The notes are held for the unlock they were opened under: when the vault locks, or is unlocked
  // afresh, they are gone from the page.
  const [held, setHeld] = useState<{ text: string; under: string | null; touched: boolean } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const text = held && until && held.under === until ? held.text : null;
  const setText = (value: string | null, touched = false) => setHeld(value === null ? null : { text: value, under: until, touched });
  // Notes only being read go back into hiding like a shown password; notes being typed stay.
  const reading = text !== null && !held?.touched;
  useEffect(() => {
    if (!reading) return;
    const timer = setTimeout(() => setHeld(null), SHOWN_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [reading]);
  if (text === null) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
        {hasNotes ? (
          <Button
            type="button"
            variant="secondary"
            disabled={pending || !unlocked || !canReveal}
            onClick={() =>
              start(async () => {
                const result = await revealAction(id, "notes", null, "SHOWN");
                if (result.ok) setText(result.value);
                else {
                  setNote(result.error);
                  if (result.locked) router.refresh();
                }
              })
            }
          >
            Show notes
          </Button>
        ) : (
          <span className="text-sd-muted">No notes.</span>
        )}
        {!hasNotes && canEdit ? (
          <Button type="button" variant="secondary" disabled={!unlocked} onClick={() => setText("", true)}>
            Add notes
          </Button>
        ) : null}
        {note ? (
          <span role="status" className="text-xs text-sd-muted">
            {note}
          </span>
        ) : null}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <textarea
        aria-label="Notes"
        value={text}
        readOnly={!canEdit}
        onChange={(e) => setText(e.target.value, true)}
        rows={5}
        spellCheck={false}
        className="w-full rounded-[0.625rem] border border-sd-input bg-white px-3 py-2 font-mono text-[0.8125rem] text-sd-title"
      />
      <div className="flex flex-wrap items-center gap-2">
        {canEdit ? (
          <Button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const form = new FormData();
                form.set("notes", text);
                const result = await saveNotesAction(id, form);
                const failed = !!result?.error || !!result?.fieldErrors;
                setNote(result?.fieldErrors?.notes?.[0] ?? result?.error ?? "Notes saved.");
                // Saved: the page goes back to dots, like a password after it is changed.
                if (!failed) {
                  setHeld(null);
                  router.refresh();
                }
              })
            }
          >
            Save notes
          </Button>
        ) : null}
        <Button type="button" variant="secondary" onClick={() => setText(null)}>
          Hide
        </Button>
        {note ? (
          <span role="status" className="text-xs text-sd-muted">
            {note}
          </span>
        ) : null}
      </div>
    </div>
  );
}