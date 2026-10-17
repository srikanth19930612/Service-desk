"use client";

import { createContext, use, useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/form";
import { Button, FormError } from "./ui";

const FormStateContext = createContext<FormState>(undefined);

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
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  hideSubmit?: boolean;
}) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <FormStateContext value={state}>
      <form action={formAction} className={className ?? "max-w-2xl space-y-4"} noValidate>
        {children}
        <FormError message={state?.error} />
        {state?.ok ? (
          <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
            {state.message ?? "Saved."}
          </p>
        ) : null}
        {hideSubmit ? null : <SubmitButton label={submitLabel} />}
      </form>
    </FormStateContext>
  );
}

export function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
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
}: {
  action: () => Promise<void | FormState>;
  label: string;
  confirm?: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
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
      <Button type="submit" variant={variant} disabled={pending}>
        {label}
      </Button>
      {state?.error ? <p className="max-w-xs text-right text-xs text-red-600">{state.error}</p> : null}
    </form>
  );
}
