"use client";

// Phase 245: the reference's Add Worklog charges: the owner (any active technician), the time taken,
// the owner's cost per hour (filled from the owner, and editable), and Tech charges and Total charges
// worked out as they are typed. Left blank, the time taken comes from the executed time on save.
import { useState, type ReactNode } from "react";
import { FieldError } from "@/components/action-form";
import { Field, Input, Select } from "@/components/ui";

type Owner = { value: string; label: string; rate: string };

export function WorklogFields({ owners, me, currency, hours, minutes, executed }: { owners: Owner[]; me: string; currency: string; hours: string; minutes: string; executed: ReactNode }) {
  const rateOf = (id: string) => owners.find((o) => o.value === id)?.rate ?? "";
  const [owner, setOwner] = useState(me);
  const [h, setH] = useState(hours);
  const [m, setM] = useState(minutes);
  const [rate, setRate] = useState(rateOf(me));
  const [other, setOther] = useState("");
  const money = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const num = (v: string) => (v.trim() === "" ? 0 : Number(v));
  const typed = h.trim() || m.trim() ? num(h) * 60 + num(m) : null;
  const tech = typed === null || !Number.isFinite(typed) || !Number.isFinite(num(rate)) ? null : Math.round((typed / 60) * num(rate) * 100) / 100;
  const total = tech === null || !Number.isFinite(num(other)) ? null : Math.round((tech + num(other)) * 100) / 100;
  return (
    <>
      <Field label="Owner" name="technicianId">
        <Select
          name="technicianId"
          options={owners}
          value={owner}
          onChange={(e) => {
            setOwner(e.target.value);
            setRate(rateOf(e.target.value));
          }}
        />
        <FieldError name="technicianId" />
      </Field>
      {executed}
      <Field label="Hours" name="hours">
        <Input name="hours" type="number" min={0} step="any" placeholder="0" value={h} onChange={(e) => setH(e.target.value)} />
      </Field>
      <Field label="Minutes" name="minutes">
        <Input name="minutes" type="number" min={0} max={59} placeholder="0" value={m} onChange={(e) => setM(e.target.value)} />
        <FieldError name="minutes" />
      </Field>
      <Field label="Cost per hour" name="ratePerHour" hint="The owner's own, unless changed here.">
        <Input name="ratePerHour" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
        <FieldError name="ratePerHour" />
      </Field>
      <Field label="Other charges" name="otherCharges" hint="Travel, parts and the like.">
        <Input name="otherCharges" inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} />
        <FieldError name="otherCharges" />
      </Field>
      <div className="text-[0.8125rem] text-sd-muted" aria-live="polite">
        <div>
          Tech charges: <output data-tech-charges className="font-medium text-sd-text tabular-nums">{tech === null ? "worked out on saving" : money(tech)}</output>
        </div>
        <div>
          Total charges: <output data-total-charges className="font-medium text-sd-text tabular-nums">{total === null ? "worked out on saving" : money(total)}</output>
        </div>
      </div>
    </>
  );
}
