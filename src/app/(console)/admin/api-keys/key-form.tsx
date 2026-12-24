"use client";

import { useActionState, useState } from "react";
import { Button, Checkbox, Field, FormError, Input, Select } from "@/components/ui";
import { createKey, type KeyFormState } from "./actions";

export function KeyForm({ people, scopes, lives }: { people: { value: string; label: string }[]; scopes: { value: string; label: string }[]; lives: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<KeyFormState, FormData>(createKey, undefined);
  const [copied, setCopied] = useState(false);
  const errors = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-3" data-key-form>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" name="name" hint="What uses it, such as Monitoring or Website form." error={errors.name}>
          <Input name="name" maxLength={80} required />
        </Field>
        <Field label="Acts as" name="userId" hint="The key sees and changes only what this technician may." error={errors.userId}>
          <Select name="userId" options={people} placeholder="Choose a technician" defaultValue="" required />
        </Field>
        <Field label="Lasts" name="life" error={errors.life}>
          <Select name="life" options={lives} defaultValue="365" />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-1 text-[0.8125rem] font-medium text-sd-title">The key may</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {scopes.map((s) => (
            <Checkbox key={s.value} name="scopes" value={s.value} label={s.label} />
          ))}
        </div>
        {errors.scopes ? <p className="mt-1 text-[0.8125rem] text-red-600">{errors.scopes.join(" ")}</p> : null}
      </fieldset>
      <FormError message={state?.error} />
      {state?.ok && state.key ? (
        <div role="status" className="space-y-2 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800" data-new-key>
          <p>{state.message}</p>
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly aria-label="The new key" value={state.key} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded border border-green-300 bg-white px-2 py-1 font-mono text-[0.8125rem] text-sd-text" />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(state.key ?? "");
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      ) : null}
      <Button type="submit" disabled={pending}>
        Create key
      </Button>
    </form>
  );
}