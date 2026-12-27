"use client";

import { createContext, Fragment, startTransition, use, useActionState, useEffect, useRef, useState, type ReactNode, type SubmitEventHandler } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/form";
import { tooMuchToSend } from "@/lib/upload-limits";
import { showFieldErrors } from "./form-errors";
import { Button, cx, FormError, groupItem, listToolButton, menuItem } from "./ui";

const FormStateContext = createContext<FormState>(undefined);
const PendingContext = createContext(false);
type GenState = (NonNullable<FormState> & { gen?: number }) | undefined;

/** Field problems whose field shows no message of its own, so they are told with the form's message instead. */
const UnplacedContext = createContext<string[]>([]);

/**
 * Wraps a server action with useActionState. Children may be server-rendered fields;
 * <FieldError name> reads the action's field errors from context. Phase 392: a refused save goes
 * to the first field with a problem.
 */
export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  className,
  hideSubmit = false,
  hideMessages = false,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  hideSubmit?: boolean;
  /** Leave messages to a <FormMessages /> placed among the children. */
  hideMessages?: boolean;
}) {
  // Each successful save bumps `gen`, which remounts the fields so they show the values the
  // server just rendered. Failed saves keep what the user typed. (React's own reset after a
  // <form action> would wipe input on errors and restore stale <select> choices on success.)
  const [state, formAction, pending] = useActionState(async (prev: GenState, formData: FormData): Promise<GenState> => {
    const result = await action(prev, formData);
    const ok = !result?.error && !result?.fieldErrors;
    return { ...result, gen: (prev?.gen ?? 0) + (ok ? 1 : 0) };
  }, undefined);
  const form = useRef<HTMLFormElement>(null);
  // Phase 502: files the server could not take are told here, before anything is sent: a request over
  // the limit is cut off on the way, and the answer would be an error page without the text typed.
  const [tooMuch, setTooMuch] = useState<FormState>(undefined);
  const shown = tooMuch ?? state;
  // The problems no field on the page shows, with the answer they came with.
  const [unplaced, setUnplaced] = useState<{ of: GenState; lines: string[] } | null>(null);
  useEffect(() => {
    if (!form.current || !state?.fieldErrors) return;
    const placed = showFieldErrors(form.current);
    const lines = Object.entries(state.fieldErrors).flatMap(([name, found]) => (placed.has(name) ? [] : (found ?? [])));
    if (lines.length) startTransition(() => setUnplaced({ of: state, lines }));
  }, [state]);
  return (
    <FormStateContext value={shown}>
      <PendingContext value={pending}>
      <UnplacedContext value={!tooMuch && unplaced && unplaced.of === state ? unplaced.lines : []}>
      <form
        ref={form}
        action={formAction}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : undefined);
          const error = tooMuchToSend(data);
          setTooMuch(error ? { error } : undefined);
          if (error) return;
          startTransition(() => formAction(data));
        }}
        className={className ?? "max-w-2xl space-y-4"}
        noValidate
      >
        <Fragment key={state?.gen ?? 0}>{children}</Fragment>
        {hideMessages ? null : <FormMessages />}
        {hideSubmit ? null : <SubmitButton label={submitLabel} />}
      </form>
      </UnplacedContext>
      </PendingContext>
    </FormStateContext>
  );
}

/** Phase 429: the action's last answer, for a child that lays the form out in steps and goes to the step a problem is on. */
export const useActionFormState = () => use(FormStateContext);

/** The form's error or success message (placed by ActionForm unless hideMessages is set). */
export function FormMessages() {
  const state = use(FormStateContext);
  const unplaced = use(UnplacedContext);
  // "Check the highlighted fields." alone would leave the person looking for a field that shows nothing.
  const message = [state?.error, ...new Set(unplaced.filter((line) => !state?.error?.includes(line)))].filter(Boolean).join(" ");
  return (
    <>
      <FormError message={message || undefined} />
      {state?.ok ? (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {state.message ?? "Saved."}
        </p>
      ) : null}
    </>
  );
}

export function SubmitButton({ label }: { label: string }) {
  const status = useFormStatus();
  const pending = use(PendingContext) || status.pending;
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Saving…" : label}
    </Button>
  );
}

/**
 * Phase 273: after a save refused because the record changed since the page was opened, the
 * changes it would replace, a link to see the record as it is now, and a box to save anyway.
 * What the person typed stays in the form either way.
 */
export function OverwriteBox({ href }: { href: string }) {
  const state = use(FormStateContext);
  const lines = state?.fieldErrors?.overwrite;
  if (!lines?.length) return null;
  return (
    <section aria-label="Changed since you opened this page" data-overwrite data-field-error="overwrite" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-medium">Changed since you opened this page:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="mt-2">
        <a href={href} target="_blank" rel="noopener" className="text-indigo-700 underline">
          See it as it is now
        </a>{" "}
        (in a new tab; what you typed here stays).
      </p>
      <label className="mt-2 flex items-center gap-2 font-medium">
        <input type="checkbox" name="overwrite" className="h-4 w-4" />
        Save anyway, replacing those changes with the values here
      </label>
    </section>
  );
}

/**
 * Phase 381: what saving would do that cannot be undone, listed from `fieldErrors[field]`, with a
 * box to tick (named `name`) to save anyway. Shows nothing until the action returns the lines.
 */
export function ConfirmLinesBox({ field, title, name, label }: { field: string; title: string; name: string; label: string }) {
  const state = use(FormStateContext);
  const lines = state?.fieldErrors?.[field];
  if (!lines?.length) return null;
  return (
    <section aria-label={title} data-field-error={field} className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <label className="mt-2 flex items-center gap-2 font-medium">
        <input type="checkbox" name={name} className="h-4 w-4" />
        {label}
      </label>
    </section>
  );
}

export function FieldError({ name }: { name: string }) {
  const state = use(FormStateContext);
  const errors = state?.fieldErrors?.[name];
  return errors?.length ? (
    <>
      {errors.map((e) => (
        <p key={e} data-field-error={name} className="mt-1 text-xs text-red-600">
          {e}
        </p>
      ))}
    </>
  ) : null;
}

/** The floating message under an action-group button, so it never stretches the bar. */
const groupMessage = "absolute left-0 top-full z-30 mt-1 w-max max-w-xs rounded border border-sd-border bg-white px-2 py-1 text-xs shadow";

/**
 * A form with a single button, for actions such as delete or toggle. Shows any error.
 * The "group" variant is an item of a record's joined action group, the "menu" variant a
 * row of the Actions menu and the "tool" variant a list toolbar button; the other variants
 * are ordinary buttons.
 */
export function ConfirmButton({
  action,
  label,
  confirm,
  variant = "secondary",
  ariaLabel,
  className,
}: {
  action: () => Promise<void | FormState>;
  label: string;
  confirm?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost" | "group" | "menu" | "tool";
  /** Accessible name when the visible label is only a symbol. */
  ariaLabel?: string;
  /** Extra classes for the button. */
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(async () => (await action()) ?? undefined, undefined);
  const onSubmit: SubmitEventHandler<HTMLFormElement> = (e) => {
    if (confirm && !window.confirm(confirm)) e.preventDefault();
  };
  if (variant === "group") {
    return (
      <form action={formAction} onSubmit={onSubmit} className="relative flex">
        <button type="submit" disabled={pending} aria-label={ariaLabel} className={cx(groupItem, "disabled:opacity-60", className)}>
          {label}
        </button>
        {state?.error ? (
          <p role="alert" className={cx(groupMessage, "text-red-600")}>
            {state.error}
          </p>
        ) : state?.ok && state.message ? (
          <p role="status" className={cx(groupMessage, "text-green-700")}>
            {state.message}
          </p>
        ) : null}
      </form>
    );
  }
  if (variant === "tool") {
    return (
      <form action={formAction} onSubmit={onSubmit} className="relative flex">
        <button type="submit" disabled={pending} aria-label={ariaLabel} className={cx(listToolButton, "disabled:opacity-60", className)}>
          {label}
        </button>
        {state?.error ? (
          <p role="alert" className={cx(groupMessage, "text-red-600")}>
            {state.error}
          </p>
        ) : state?.ok && state.message ? (
          <p role="status" className={cx(groupMessage, "text-green-700")}>
            {state.message}
          </p>
        ) : null}
      </form>
    );
  }
  if (variant === "menu") {
    return (
      <form action={formAction} onSubmit={onSubmit}>
        <button type="submit" disabled={pending} aria-label={ariaLabel} className={cx(menuItem, "disabled:opacity-60", className)}>
          {label}
        </button>
        {state?.error ? (
          <p role="alert" className="px-3 pb-1 text-xs text-red-600">
            {state.error}
          </p>
        ) : state?.ok && state.message ? (
          <p role="status" className="px-3 pb-1 text-xs text-green-700">
            {state.message}
          </p>
        ) : null}
      </form>
    );
  }
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col items-end gap-1">
      <Button type="submit" variant={variant} disabled={pending} aria-label={ariaLabel} className={className}>
        {label}
      </Button>
      {state?.error ? <p className="max-w-xs text-right text-xs text-red-600">{state.error}</p> : null}
      {state?.ok && state.message ? <p className="max-w-xs text-right text-xs text-green-700">{state.message}</p> : null}
    </form>
  );
}

/**
 * Phase 316: ConfirmButton without a form of its own, for a place that may sit inside another form
 * (the request's side panel, whose properties are one form when spot edit is on): a form inside a
 * form is dropped by the browser, so its button would submit the outer one. This calls the action
 * directly after the confirmation and shows a refusal beside the button.
 */
export function ConfirmActionButton({ action, label, confirm, ariaLabel, className }: { action: () => Promise<void | FormState>; label: string; confirm: string; ariaLabel?: string; className?: string }) {
  const [state, run, pending] = useActionState(async () => (await action()) ?? undefined, undefined);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        disabled={pending}
        aria-label={ariaLabel}
        className={className}
        onClick={() => {
          if (window.confirm(confirm)) startTransition(run);
        }}
      >
        {label}
      </Button>
      {state?.error ? (
        <span role="alert" className="max-w-xs text-right text-xs text-red-600">
          {state.error}
        </span>
      ) : null}
    </span>
  );
}
