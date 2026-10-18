"use client";

import { createContext, Fragment, startTransition, use, useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/form";
import { Button, FormError } from "./ui";

const FormStateContext = createContext<FormState>(undefined);
const PendingContext = createContext(false);
type GenState = (NonNullable<FormState> & { gen?: number }) | undefined;

/**
 * Wraps a server action with useActionState. Children may be server-rendered fields;
 * <FieldError name> reads the action's field errors from context.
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
  return (
    <FormStateContext value={state}>
      <PendingContext value={pending}>
      <form
        action={formAction}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter;
          const data = new FormData(e.currentTarget, submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : undefined);
          startTransition(() => formAction(data));
        }}
        className={className ?? "max-w-2xl space-y-4"}
        noValidate
      >
        <Fragment key={state?.gen ?? 0}>{children}</Fragment>
        {hideMessages ? null : <FormMessages />}
        {hideSubmit ? null : <SubmitButton label={submitLabel} />}
      </form>
      </PendingContext>
    </FormStateContext>
  );
}

/** The form's error or success message (placed by ActionForm unless hideMessages is set). */
export function FormMessages() {
  const state = use(FormStateContext);
  return (
    <>
      <FormError message={state?.error} />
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

export function FieldError({ name }: { name: string }) {
  const state = use(FormStateContext);
  const errors = state?.fieldErrors?.[name];
  return errors?.length ? (
    <>
      {errors.map((e) => (
        <p key={e} className="mt-1 text-xs text-red-600">
          {e}
        </p>
      ))}
    </>
  ) : null;
}

/** A form with a single button, for actions such as delete or toggle. Shows any error. */
export function ConfirmButton({
  action,
  label,
  confirm,
  variant = "secondary",
  ariaLabel,
}: {
  action: () => Promise<void | FormState>;
  label: string;
  confirm?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  /** Accessible name when the visible label is only a symbol. */
  ariaLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(async () => (await action()) ?? undefined, undefined);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="flex flex-col items-end gap-1"
    >
      <Button type="submit" variant={variant} disabled={pending} aria-label={ariaLabel}>
        {label}
      </Button>
      {state?.error ? <p className="max-w-xs text-right text-xs text-red-600">{state.error}</p> : null}
      {state?.ok && state.message ? <p className="max-w-xs text-right text-xs text-green-700">{state.message}</p> : null}
    </form>
  );
}
