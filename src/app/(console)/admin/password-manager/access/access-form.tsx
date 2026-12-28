"use client";

// Phase 512: the access form: a person, one of two levels, and all sites or the ones ticked. A
// customer ticked whole takes in the sites added to it later.
import { useState } from "react";
import { ActionForm, FieldError } from "@/components/action-form";
import { cx, Field, Input, Select } from "@/components/ui";
import { LEVEL_HINTS, LEVELS, type AccessLevel, type OwnAccess } from "@/lib/vault/levels";
import { saveAccessAction } from "./actions";

type Place = { id: string; name: string };
type Customer = Place & { sites: Place[] };

const box = "flex cursor-pointer items-start gap-2.5 rounded border px-3 py-2.5";

export function AccessForm({ person, technicians, access, customers, loose, unlocked }: { person: Place | null; technicians: { id: string; name: string; email: string }[]; access: OwnAccess | null; customers: Customer[]; loose: Place[]; unlocked: boolean }) {
  const [level, setLevel] = useState<AccessLevel>(access?.level ?? "USE");
  const [all, setAll] = useState(access ? access.allSites : false);
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set(access?.customerIds));
  const [some, setSome] = useState<ReadonlySet<string>>(new Set(access?.siteIds));
  const [find, setFind] = useState("");
  const flip = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const word = find.trim().toLowerCase();
  const matches = (c: Customer) => !word || c.name.toLowerCase().includes(word) || c.sites.some((s) => s.name.toLowerCase().includes(word));
  const picked = whole.size + some.size;

  return (
    <ActionForm action={saveAccessAction.bind(null, person?.id ?? null)} submitLabel={access ? "Save" : "Give access"} className="space-y-6">
      {person ? null : (
        <Field label="Technician" name="userId">
          <Select name="userId" options={technicians.map((t) => ({ value: t.id, label: `${t.name} (${t.email})` }))} placeholder="Choose" />
          <FieldError name="userId" />
        </Field>
      )}

      <fieldset>
        <legend className="mb-2 text-[0.8125rem] font-semibold text-sd-text">What may they do?</legend>
        <div className="space-y-2">
          {(Object.keys(LEVELS) as AccessLevel[]).map((l) => (
            <label key={l} className={cx(box, level === l ? "border-indigo-500 bg-indigo-50" : "border-sd-input bg-white hover:bg-slate-50")}>
              <input type="radio" name="level" value={l} checked={level === l} onChange={() => setLevel(l)} className="mt-1 h-4 w-4 accent-indigo-600" />
              <span>
                <span className="block text-[0.875rem] font-semibold text-sd-title">{LEVELS[l]}</span>
                <span className="block text-[0.8125rem] text-sd-muted">{LEVEL_HINTS[l]}</span>
              </span>
            </label>
          ))}
        </div>
        <FieldError name="level" />
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-[0.8125rem] font-semibold text-sd-text">Which sites?</legend>
        <div className="flex flex-wrap gap-2">
          <label className={cx(box, "items-center", all ? "border-indigo-500 bg-indigo-50" : "border-sd-input bg-white")}>
            <input type="radio" name="where" value="all" checked={all} onChange={() => setAll(true)} className="h-4 w-4 accent-indigo-600" />
            <span className="text-[0.875rem] font-semibold text-sd-title">All sites</span>
          </label>
          <label className={cx(box, "items-center", all ? "border-sd-input bg-white" : "border-indigo-500 bg-indigo-50")}>
            <input type="radio" name="where" value="some" checked={!all} onChange={() => setAll(false)} className="h-4 w-4 accent-indigo-600" />
            <span className="text-[0.875rem] font-semibold text-sd-title">Only the ones I tick{!all && picked ? ` (${picked})` : ""}</span>
          </label>
        </div>
        {all ? null : (
          <div className="mt-3 rounded border border-sd-border">
            {/* Posted whatever the search box hides. */}
            {[...whole].map((id) => (
              <input key={id} type="hidden" name="customer" value={id} />
            ))}
            {[...some].map((id) => (
              <input key={id} type="hidden" name="site" value={id} />
            ))}
            <div className="border-b border-sd-border p-2">
              <Input aria-label="Find a customer or site" placeholder="Find a customer or site" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? e.preventDefault() : undefined)} className="!mt-0" />
            </div>
            <ul className="max-h-80 overflow-y-auto p-2" aria-label="Customers and sites">
              {customers.filter(matches).map((c) => (
                <li key={c.id} className="mb-2">
                  <label className="flex min-h-8 items-center gap-2 text-[0.875rem] font-semibold text-sd-title">
                    <input type="checkbox" checked={whole.has(c.id)} onChange={() => setWhole(flip(whole, c.id))} className="h-4 w-4 accent-indigo-600" />
                    {c.name}: all sites
                  </label>
                  {whole.has(c.id) ? null : (
                    <ul className="ml-6">
                      {c.sites.map((s) => (
                        <li key={s.id}>
                          <label className="flex min-h-8 items-center gap-2 text-[0.875rem] text-sd-text">
                            <input type="checkbox" checked={some.has(s.id)} onChange={() => setSome(flip(some, s.id))} className="h-4 w-4 accent-indigo-600" />
                            {s.name}
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {loose.filter((s) => !word || s.name.toLowerCase().includes(word)).map((s) => (
                <li key={s.id}>
                  <label className="flex min-h-8 items-center gap-2 text-[0.875rem] text-sd-text">
                    <input type="checkbox" checked={some.has(s.id)} onChange={() => setSome(flip(some, s.id))} className="h-4 w-4 accent-indigo-600" />
                    {s.name}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
        <FieldError name="places" />
        {all ? null : <p className="mt-1.5 text-xs text-sd-muted">A password kept without a site is seen only by people with all sites.</p>}
      </fieldset>
      {unlocked ? null : <p className="text-[0.8125rem] text-amber-700">Type your 6-digit code above first.</p>}
    </ActionForm>
  );
}
