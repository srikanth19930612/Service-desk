"use client";

import { Plus, X } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { ActionForm, FieldError, FormMessages, SubmitButton } from "@/components/action-form";
import { FormFooter } from "@/components/screens";
import { Button, ButtonLink, Field, Input, Select, Textarea } from "@/components/ui";
import { previewConfigAction, type Preview } from "./actions";

type Option = { value: string; label: string };
type Block = { key: number; ciTypeId?: string; stateId?: string; siteId?: string; nameContains?: string };

const MAX_BLOCKS = 10;
const blockLabel = "block text-[0.8125rem] font-semibold text-sd-text";

/** New and edit forms of a baseline configuration. */
export function BaselineConfigForm({
  action,
  values,
  options,
  submitLabel,
  cancelHref,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  values: { name?: string; description?: string | null; kind?: "CONFIGURATION" | "BUSINESS_VIEW"; conditions?: Omit<Block, "key">[]; businessViewId?: string | null };
  /** CI types in tree order, already indented. */
  options: { types: Option[]; states: Option[]; sites: Option[]; views: Option[] };
  submitLabel: string;
  cancelHref: string;
}) {
  const uid = useId();
  const [kind, setKind] = useState(values.kind ?? "CONFIGURATION");
  const [blocks, setBlocks] = useState<Block[]>(() => (values.conditions?.length ? values.conditions : [{}]).map((c, i) => ({ ...c, key: i })));
  const [nextKey, setNextKey] = useState(blocks.length);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, start] = useTransition();

  const add = () => {
    setBlocks((b) => [...b, { key: nextKey }]);
    setNextKey((k) => k + 1);
    setPreview(null);
  };
  const remove = (key: number) => {
    setBlocks((b) => b.filter((x) => x.key !== key));
    setPreview(null);
  };
  const runPreview = (form: HTMLFormElement | null) => {
    if (!form) return;
    const data = new FormData(form);
    start(async () => setPreview(await previewConfigAction(data)));
  };
  const total = preview && "rows" in preview ? preview.rows.reduce((n, r) => n + r.count, 0) : 0;

  return (
    <ActionForm action={action} className="sd-form max-w-3xl space-y-4" hideSubmit hideMessages>
      <Field label="Name" name="name">
        <Input name="name" defaultValue={values.name ?? ""} maxLength={120} />
        <FieldError name="name" />
      </Field>
      <Field label="Description" name="description">
        <Textarea name="description" rows={3} defaultValue={values.description ?? ""} />
        <FieldError name="description" />
      </Field>
      <fieldset className="field">
        <legend className="field-label block text-[0.8125rem] font-semibold text-sd-text">Baseline type</legend>
        <div className="field-control flex flex-wrap gap-x-5 gap-y-1 pt-1.5 text-[0.875rem] text-sd-text">
          {(
            [
              ["CONFIGURATION", "Configuration based"],
              ["BUSINESS_VIEW", "Business view based"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="kind"
                value={value}
                checked={kind === value}
                onChange={() => {
                  setKind(value);
                  setPreview(null);
                }}
                className="h-4 w-4 accent-indigo-600"
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {kind === "CONFIGURATION" ? (
        <div className="space-y-3" data-item="conditions">
          {blocks.map((b, i) => {
            const id = (f: string) => `${uid}-cond-${b.key}-${f}`;
            return (
              <fieldset key={b.key} className="relative rounded-[0.875rem] border border-sd-border bg-sd-panel p-3 pr-11">
                <legend className="px-1 text-xs font-semibold uppercase tracking-[0.06em] text-sd-muted">Applies to {blocks.length > 1 ? `(${i + 1})` : ""}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={blockLabel} htmlFor={id("type")}>
                      CI type
                    </label>
                    <Select id={id("type")} name={`cond.${i}.ciTypeId`} options={options.types} placeholder="— Choose a CI type —" defaultValue={b.ciTypeId ?? ""} onChange={() => setPreview(null)} />
                  </div>
                  <div>
                    <label className={blockLabel} htmlFor={id("state")}>
                      State
                    </label>
                    <Select id={id("state")} name={`cond.${i}.stateId`} options={options.states} placeholder="Any state" defaultValue={b.stateId ?? ""} onChange={() => setPreview(null)} />
                  </div>
                  <div>
                    <label className={blockLabel} htmlFor={id("site")}>
                      Site
                    </label>
                    <Select id={id("site")} name={`cond.${i}.siteId`} options={options.sites} placeholder="Any site" defaultValue={b.siteId ?? ""} onChange={() => setPreview(null)} />
                  </div>
                  <div>
                    <label className={blockLabel} htmlFor={id("name")}>
                      Name contains
                    </label>
                    <Input id={id("name")} name={`cond.${i}.nameContains`} defaultValue={b.nameContains ?? ""} maxLength={100} onChange={() => setPreview(null)} />
                  </div>
                </div>
                {blocks.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => remove(b.key)}
                    aria-label={`Remove CI type ${i + 1}`}
                    title="Remove"
                    className="absolute right-2 top-3 inline-flex h-7 w-7 items-center justify-center rounded-md text-sd-muted hover:bg-slate-100 hover:text-sd-title"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                ) : null}
              </fieldset>
            );
          })}
          <FieldError name="conditions" />
          <p className="text-xs text-sd-muted">A CI is captured when it matches any block: its CI type or a type under it, and the state, site and name given.</p>
        </div>
      ) : (
        <Field label="Business view" name="businessViewId" hint="A baseline captures the CIs the view draws when it is taken.">
          <Select name="businessViewId" options={options.views} placeholder="— Choose a business view —" defaultValue={values.businessViewId ?? ""} onChange={() => setPreview(null)} />
          <FieldError name="businessViewId" />
        </Field>
      )}

      <div className="flex flex-wrap items-center gap-3 text-[0.8125rem]">
        <Button type="button" variant="secondary" disabled={pending} onClick={(e) => runPreview(e.currentTarget.form)}>
          {pending ? "Counting…" : "Preview CIs"}
        </Button>
        {kind === "CONFIGURATION" && blocks.length < MAX_BLOCKS ? (
          <Button type="button" variant="ghost" onClick={add}>
            <Plus className="mr-1 inline h-4 w-4" aria-hidden />
            Add CI type
          </Button>
        ) : null}
      </div>
      <div aria-live="polite" data-item="preview">
        {preview ? (
          "error" in preview ? (
            <p className="text-[0.8125rem] text-amber-700">{preview.error}</p>
          ) : (
            <div className="max-w-md rounded-[0.875rem] border border-sd-border p-3 text-[0.8125rem]">
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-sd-muted">Preview CIs</h3>
              {preview.rows.length ? (
                <table className="w-full">
                  <thead className="sr-only">
                    <tr>
                      <th>CI type</th>
                      <th>CIs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r) => (
                      <tr key={r.type}>
                        <td className="py-0.5">{r.type}</td>
                        <td className="py-0.5 text-right tabular-nums">{r.count}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-sd-border font-semibold">
                      <td className="pt-1">All CIs</td>
                      <td className="pt-1 text-right tabular-nums">{total}</td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <p className="text-sd-muted">No CIs match yet.</p>
              )}
              {preview.note ? <p className="mt-1.5 text-xs text-sd-muted">{preview.note}</p> : null}
            </div>
          )
        ) : null}
      </div>

      <FormMessages />
      <FormFooter>
        <SubmitButton label={submitLabel} />
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
      </FormFooter>
    </ActionForm>
  );
}
