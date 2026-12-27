"use client";

// Phase 429: the service contract form in six steps: contract details, scope and assets, service
// levels, visits and staffing, billing and renewal, and a review of all of it. It is one form:
// every step's fields are on the page and are sent together; a step only shows or hides them.
// What follows from the numbers (the term in days, the visit cycles, the tax and the total, the
// reminder day and the notice deadline) is worked out here as they are typed, with the same
// functions the server uses.
import { startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import { FieldError, FormMessages, SubmitButton, useActionFormState } from "@/components/action-form";
import { CheckList } from "@/components/check-list";
import { showFieldErrors } from "@/components/form-errors";
import { Button, Card, Checkbox, Field, Input, Select, Textarea, cx } from "@/components/ui";
import {
  INVOICE_TIMING,
  KIND_SHORT,
  LABOUR_COVER,
  RENEWAL_METHOD,
  SERVICE_BILLING,
  SPARES_COVER,
  SUPPORT_HOURS,
  TICKET_INTAKE,
  VISIT_FREQUENCY,
  cycleDates,
  daysBeforeEnd,
  minutesText,
  termDays,
  visitCount,
  withTax,
  type ServiceContractKind,
  type VisitFrequency,
} from "@/lib/service-contracts/terms";

type Option = { value: string; label: string };
export type WizardSite = { id: string; name: string; isActive: boolean; checked: boolean; address: string; contact: string };
export type WizardAsset = { siteId: string; system: string; item: string; quantity: string; serials: string };
export type WizardTarget = { priorityId: string; name: string; response: string; onsite: string; resolution: string };

export const STEPS = ["Contract details", "Scope and assets", "Service levels", "Visits and staffing", "Billing and renewal", "Review"] as const;

const KIND_CARDS: Record<ServiceContractKind, { title: string; about: string }> = {
  AMC: { title: "AMC", about: "Annual maintenance: preventive visits and breakdown calls." },
  CMC: { title: "CMC", about: "Comprehensive maintenance: labour and parts included." },
  OM: { title: "O&M", about: "Operations and maintenance: your engineers run the site in shifts." },
  WARRANTY: { title: "Warranty", about: "Support during the warranty of what you supplied." },
  OTHER: { title: "Other", about: "Any other service agreement." },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 10 Apr 2027, the same on the server and in any browser. */
const dayWords = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const toDay = (s: string | undefined) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};
const toNumber = (s: string | undefined) => (s?.trim() && Number.isFinite(Number(s)) ? Number(s) : null);

/** What the form holds, by field name: what the review, the tiles and the sums read. */
type Snap = Record<string, string[] | undefined>;
const one = (snap: Snap, name: string) => snap[name]?.[0]?.trim() ?? "";

function fromForm(form: HTMLFormElement): Snap {
  const snap: Snap = {};
  for (const [name, value] of new FormData(form).entries()) if (typeof value === "string") (snap[name] ??= []).push(value);
  return snap;
}

const star = "after:ml-0.5 after:text-red-600 after:content-['*']";

/** A field with its label, the message of a refused save, and a star when the step asks for it. */
function F({ label, name, hint, required, className, children }: { label: string; name: string; hint?: string; required?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <Field label={required ? <span className={star}>{label}</span> : label} name={name} hint={hint}>
        {children}
        <FieldError name={name} />
      </Field>
    </div>
  );
}

function Part({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
      <h3 className="text-[0.9375rem] font-bold text-sd-title">{title}</h3>
      {about ? <p className="mt-0.5 text-[0.8125rem] text-sd-muted">{about}</p> : null}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

const grid = "grid gap-x-5 gap-y-4 sm:grid-cols-2";
const cell = "mt-0";
const th = "px-2 py-1.5 text-left text-xs font-semibold text-sd-muted";

function ReviewPart({ title, step, onEdit, rows }: { title: string; step: number; onEdit: ((step: number) => void) | null; rows: [string, ReactNode][] }) {
  return (
    <Card className="p-4 sm:p-5" data-review={step}>
      <div className="flex items-center gap-3">
        <h3 className="text-[0.9375rem] font-bold text-sd-title">{title}</h3>
        {onEdit ? (
          <button type="button" onClick={() => onEdit(step)} className="ml-auto text-[0.8125rem] font-semibold text-indigo-700 hover:underline">
            Change
          </button>
        ) : null}
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-[0.8125rem] sm:grid-cols-[13rem_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-sd-muted">{label}</dt>
            <dd className="min-w-0 whitespace-pre-line break-words text-sd-title">{value === "" || value === null || value === undefined ? "—" : value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function ContractWizard({
  isNew,
  canEdit,
  customerName,
  currency,
  values,
  allSites,
  sites,
  assets,
  targets,
  slaOptions,
  slaChosen,
  technicians,
  startStep,
}: {
  isNew: boolean;
  canEdit: boolean;
  customerName: string;
  currency: string;
  /** The fields that hold one value, by name. */
  values: Record<string, string>;
  allSites: boolean;
  sites: WizardSite[];
  assets: WizardAsset[];
  targets: WizardTarget[];
  slaOptions: Option[];
  slaChosen: string[];
  technicians: Option[];
  startStep: number;
}) {
  // Someone who may only look sees the review.
  const [step, setStep] = useState(canEdit ? startStep : 6);
  const [kind, setKind] = useState(values.kind || "AMC");
  const [everySite, setEverySite] = useState(allSites);
  const [plan, setPlan] = useState(values.visitPlan ?? "");
  const [rows, setRows] = useState(() => (assets.length ? assets : isNew ? [{ siteId: "", system: "", item: "", quantity: "1", serials: "" }] : []).map((a, key) => ({ key, ...a })));
  const nextKey = useRef(rows.length);
  const [siteProblem, setSiteProblem] = useState("");
  // What the page was drawn with; after that, what the form holds.
  const [snap, setSnap] = useState<Snap>(() => ({
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, [v]])),
    allSites: allSites ? ["on"] : undefined,
    siteIds: sites.filter((s) => s.checked).map((s) => s.id),
    ...Object.fromEntries(sites.flatMap((s) => [[`siteAddress_${s.id}`, [s.address]], [`siteContact_${s.id}`, [s.contact]]])),
    assetSite: assets.map((a) => a.siteId),
    assetSystem: assets.map((a) => a.system),
    assetItem: assets.map((a) => a.item),
    assetQty: assets.map((a) => a.quantity),
    assetSerials: assets.map((a) => a.serials),
    targetPriority: targets.map((t) => t.priorityId),
    targetResponse: targets.map((t) => t.response),
    targetOnsite: targets.map((t) => t.onsite),
    targetResolution: targets.map((t) => t.resolution),
    slaIds: slaChosen,
  }));
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(step);
  const afterStep = useRef<"errors" | "invalid" | null>(null);
  const state = useActionFormState();
  const form = () => root.current?.closest("form") ?? null;
  const section = (n: number) => root.current?.querySelector<HTMLElement>(`[data-step="${n}"]`) ?? null;
  const sync = () => {
    const f = form();
    if (f && canEdit) setSnap(fromForm(f));
  };

  /** The first field of a step that the browser finds missing or wrong. */
  const firstInvalid = (n: number) =>
    [...(section(n)?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea") ?? [])].find((el) => !el.disabled && !el.closest("[hidden]:not([data-step])") && !el.checkValidity()) ?? null;
  /** Step 2 has one rule the browser cannot check: some site is covered. */
  const sitesMissing = () => {
    const f = form();
    return Boolean(f && !new FormData(f).get("allSites") && !new FormData(f).getAll("siteIds").length);
  };
  const stepProblem = (n: number): boolean => {
    if (!canEdit) return false;
    const bad = firstInvalid(n);
    if (bad) {
      bad.reportValidity();
      return true;
    }
    if (n === 2 && sitesMissing()) {
      setSiteProblem("Tick the sites it covers, or choose every site.");
      return true;
    }
    return false;
  };
  const go = (n: number) => {
    sync();
    setSiteProblem("");
    setStep(n);
  };
  const next = () => {
    if (!stepProblem(step)) go(Math.min(6, step + 1));
  };
  /** Before a save: the first step with something missing is shown, with the browser's own message on the field. */
  const checkAll = () => {
    for (let n = 1; n <= 5; n++) {
      if (firstInvalid(n) || (n === 2 && sitesMissing())) {
        if (n === step) stepProblem(n);
        else {
          afterStep.current = "invalid";
          go(n);
        }
        return false;
      }
    }
    return true;
  };

  // A save the server refused: go to the step its first message is on, then to the field.
  useEffect(() => {
    if (!state?.fieldErrors || !root.current) return;
    const first = root.current.querySelector<HTMLElement>("[data-field-error]");
    const at = Number(first?.closest<HTMLElement>("[data-step]")?.dataset.step ?? 0);
    if (at && at !== shown.current) {
      afterStep.current = "errors";
      startTransition(() => setStep(at));
    }
  }, [state]);
  useEffect(() => {
    shown.current = step;
    const what = afterStep.current;
    afterStep.current = null;
    const f = root.current?.closest("form");
    if (what === "errors" && f) showFieldErrors(f);
    else if (what === "invalid") {
      const bad = [...(root.current?.querySelectorAll<HTMLInputElement>(`[data-step="${step}"] input, [data-step="${step}"] select, [data-step="${step}"] textarea`) ?? [])].find((el) => !el.disabled && !el.closest("[hidden]:not([data-step])") && !el.checkValidity());
      if (bad) bad.reportValidity();
      else if (step === 2) startTransition(() => setSiteProblem("Tick the sites it covers, or choose every site."));
    }
  }, [step]);

  // What follows from the numbers.
  const start = toDay(one(snap, "startDate"));
  const end = toDay(one(snap, "endDate"));
  const days = start && end && end.getTime() >= start.getTime() ? termDays(start, end) : null;
  const ticked = snap.siteIds ?? [];
  const activeSites = sites.filter((s) => s.isActive).length;
  const coveredCount = everySite ? activeSites : ticked.length;
  const cycle = plan in VISIT_FREQUENCY ? VISIT_FREQUENCY[plan as VisitFrequency] : null;
  const first = toDay(one(snap, "firstVisitOn"));
  const cycles = cycle && first && end ? cycleDates(first, end, cycle.months) : [];
  const perSite = one(snap, "visitPerSite") !== "cycle";
  const cycleVisits = cycles.length * (perSite ? Math.max(1, coveredCount) : 1);
  const evenVisits = plan === "EVEN" && start && end ? visitCount(start, end, toNumber(one(snap, "visitsPerYear")) ?? 0) : 0;
  const plannedVisits = cycle ? cycleVisits : evenVisits;
  const value = toNumber(one(snap, "value"));
  const taxed = withTax(value, toNumber(one(snap, "gstRate")));
  const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n));
  const remindOn = end && toNumber(one(snap, "notifyDaysBefore")) !== null ? daysBeforeEnd(end, toNumber(one(snap, "notifyDaysBefore"))!) : null;
  const noticeBy = end && toNumber(one(snap, "noticeDays")) !== null ? daysBeforeEnd(end, toNumber(one(snap, "noticeDays"))!) : null;

  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "";
  const person = (id: string) => technicians.find((t) => t.value === id)?.label ?? "";
  const pick = (choices: Record<string, string>, v: string) => choices[v] ?? "";
  const siteOptions = sites.map((s) => ({ value: s.id, label: s.isActive ? s.name : `${s.name} (switched off)` }));
  const tiles: [string, string][] = [
    ["Contract period", days ? `${days} ${days === 1 ? "day" : "days"}` : "—"],
    ["Covered sites", everySite ? `Every site (${activeSites})` : `${ticked.length} ${ticked.length === 1 ? "site" : "sites"}`],
    ["Planned visits", String(plannedVisits)],
    ["Value including GST", money(taxed?.total)],
  ];

  const edit = canEdit ? go : null;
  const reviewTargets = (snap.targetPriority ?? []).flatMap((id, i) => {
    const [r, o, s] = [toNumber(snap.targetResponse?.[i]), toNumber(snap.targetOnsite?.[i]), toNumber(snap.targetResolution?.[i])];
    return r || s ? [`${targets.find((t) => t.priorityId === id)?.name ?? "Priority"}: response ${minutesText(r)}, ${o ? `on site ${minutesText(o)}, ` : ""}resolution ${minutesText(s)}`] : [];
  });
  const reviewAssets = (snap.assetSystem ?? []).flatMap((system, i) => {
    const item = snap.assetItem?.[i]?.trim() ?? "";
    if (!system.trim() && !item) return [];
    const where = siteName(snap.assetSite?.[i] ?? "");
    return [`${snap.assetQty?.[i]?.trim() || "1"} × ${system.trim()}, ${item}${where ? ` at ${where}` : ""}`];
  });
  const reviewSites = everySite
    ? `Every site of ${customerName}`
    : ticked
        .map((id) => [siteName(id), one(snap, `siteAddress_${id}`), one(snap, `siteContact_${id}`)].filter(Boolean).join(", "))
        .filter(Boolean)
        .join("\n");

  return (
    <div
      ref={root}
      data-contract-wizard
      onChange={sync}
      onKeyDown={(e) => {
        // Enter in a box would send the whole form from the middle of a step.
        if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type !== "submit" && e.target.type !== "search") e.preventDefault();
      }}
      className="space-y-4"
    >
      <ol className={cx("flex-wrap gap-1.5", canEdit ? "flex" : "hidden")} aria-label="Steps">
        {STEPS.map((title, i) => {
          const n = i + 1;
          return (
            <li key={title}>
              <button
                type="button"
                onClick={() => go(n)}
                aria-current={n === step ? "step" : undefined}
                data-step-tab={n}
                className={cx(
                  "flex h-9 items-center gap-2 rounded-full border px-3 text-[0.8125rem] font-semibold transition-colors",
                  n === step ? "border-indigo-600 bg-indigo-600 text-white" : "border-sd-border bg-white text-sd-text hover:border-sd-input hover:bg-slate-50",
                )}
              >
                <span className={cx("flex h-5 w-5 items-center justify-center rounded-full text-[0.6875rem] font-bold", n === step ? "bg-white/20" : "bg-slate-100 text-sd-muted")}>{n}</span>
                {title}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-contract-summary>
        {tiles.map(([label, text]) => (
          <Card key={label} className="p-3.5">
            <p className="text-xs font-semibold text-sd-muted">{label}</p>
            <p className="mt-0.5 text-lg font-bold text-sd-title" suppressHydrationWarning>
              {text}
            </p>
          </Card>
        ))}
      </div>

      {/* Step 1 */}
      <section data-step={1} hidden={step !== 1} aria-label={STEPS[0]} className="space-y-4">
        <Part title="Contract type">
          <div role="radiogroup" aria-label="Contract type" className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {(Object.keys(KIND_CARDS) as ServiceContractKind[]).map((k) => (
              <label key={k} className="cursor-pointer rounded-xl border border-sd-border bg-white p-3 transition-colors hover:border-sd-input has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-indigo-500/20">
                <input type="radio" name="kind" value={k} defaultChecked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                <span className="block text-[0.9375rem] font-bold text-sd-title">{KIND_CARDS[k].title}</span>
                <span className="mt-0.5 block text-xs text-sd-muted">{KIND_CARDS[k].about}</span>
              </label>
            ))}
          </div>
          <FieldError name="kind" />
        </Part>
        <Part title="Customer and contract">
          <div className={grid}>
            <F label="Customer" name="customerName" hint={isNew ? undefined : "A contract stays with its customer."}>
              <Input name="customerName" value={customerName} readOnly />
              <FieldError name="customerId" />
            </F>
            <F label="Name" name="name" required hint="What you call it, such as AMC 2027-28, head office. The customer can read it in the portal.">
              <Input name="name" defaultValue={values.name} required maxLength={200} />
            </F>
            <F label="Contract owner" name="ownerId" required hint="The technician who looks after it and hears when it is about to end.">
              <Select name="ownerId" options={technicians} placeholder="— Choose —" defaultValue={values.ownerId} required />
            </F>
            <F label="Customer contact" name="contactName" required>
              <Input name="contactName" defaultValue={values.contactName} required maxLength={200} autoComplete="off" />
            </F>
            <F label="Contact email" name="contactEmail" required>
              <Input name="contactEmail" type="email" defaultValue={values.contactEmail} required maxLength={200} autoComplete="off" />
            </F>
            <F label="Contact number" name="contactPhone">
              <Input name="contactPhone" type="tel" defaultValue={values.contactPhone} maxLength={60} autoComplete="off" />
            </F>
            <F label="PO or agreement reference" name="customerRef" hint="The customer's order or agreement number.">
              <Input name="customerRef" defaultValue={values.customerRef} maxLength={100} />
            </F>
            <F label="Contract number" name="contractNo" hint="Your own number for it, as printed on the agreement.">
              <Input name="contractNo" defaultValue={values.contractNo} maxLength={100} />
            </F>
            <F label="Agreement link" name="agreementUrl" hint="Where the signed copy is kept.">
              <Input name="agreementUrl" type="url" defaultValue={values.agreementUrl} maxLength={500} placeholder="https://" />
            </F>
            <div className="hidden sm:block" />
            <F label="Start date" name="startDate" required>
              <Input name="startDate" type="date" defaultValue={values.startDate} required />
            </F>
            <F label="End date" name="endDate" required hint="Both the start and the end date count toward the coverage period.">
              <Input name="endDate" type="date" defaultValue={values.endDate} required />
            </F>
          </div>
        </Part>
      </section>

      {/* Step 2 */}
      <section data-step={2} hidden={step !== 2} aria-label={STEPS[1]} className="space-y-4">
        <Part title="Covered sites" about={`The sites of ${customerName} this contract covers. A request falls under it when its site is covered.`}>
          <Checkbox id="contract-all-sites" name="allSites" label={`Every site of ${customerName}`} defaultChecked={allSites} onChange={(e) => setEverySite(e.target.checked)} />
          <div role="group" aria-label="Only these sites" hidden={everySite} className="mt-3 space-y-2">
            {sites.length ? (
              sites.map((s) => (
                <div key={s.id} className="grid items-center gap-2 rounded-lg border border-sd-border p-2 sm:grid-cols-[minmax(10rem,1fr)_minmax(0,1.5fr)_minmax(0,1.2fr)]">
                  <label className="flex items-center gap-2 text-[0.875rem] font-medium text-sd-title">
                    <input type="checkbox" name="siteIds" value={s.id} defaultChecked={s.checked} className="h-4 w-4 rounded border-sd-input accent-indigo-600" />
                    {s.isActive ? s.name : `${s.name} (switched off)`}
                  </label>
                  <Input id={`siteAddress_${s.id}`} name={`siteAddress_${s.id}`} defaultValue={s.address} maxLength={500} aria-label={`Service address at ${s.name}`} placeholder="Service address" className={cell} />
                  <Input id={`siteContact_${s.id}`} name={`siteContact_${s.id}`} defaultValue={s.contact} maxLength={200} aria-label={`Site contact and phone at ${s.name}`} placeholder="Site contact and phone" className={cell} />
                </div>
              ))
            ) : (
              <p className="text-[0.8125rem] text-sd-muted">This customer has no sites yet. Add them under Setup, Customers.</p>
            )}
          </div>
          {siteProblem ? (
            <p data-field-error="siteIds" role="alert" className="mt-2 text-xs text-red-600">
              {siteProblem}
            </p>
          ) : (
            <FieldError name="siteIds" />
          )}
        </Part>

        <Part title="Covered assets" about="Group identical equipment by site, model and coverage.">
          {rows.length ? (
            <div className="overflow-x-auto" data-contract-assets>
              <table className="w-full min-w-[46rem] border-separate border-spacing-x-1 border-spacing-y-1">
                <thead>
                  <tr>
                    <th className={th}>Covered site</th>
                    <th className={th}>System</th>
                    <th className={th}>Make, model or service</th>
                    <th className={cx(th, "w-24")}>Quantity</th>
                    <th className={th}>Serial numbers or inventory reference</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.key} data-asset-row>
                      <td>
                        <Select id={`assetSite-${r.key}`} name="assetSite" options={siteOptions} placeholder="Any covered site" defaultValue={r.siteId} aria-label={`Site of equipment group ${i + 1}`} className={cell} />
                      </td>
                      <td>
                        <Input id={`assetSystem-${r.key}`} name="assetSystem" defaultValue={r.system} maxLength={100} aria-label={`System of equipment group ${i + 1}`} placeholder="CCTV" className={cell} />
                      </td>
                      <td>
                        <Input id={`assetItem-${r.key}`} name="assetItem" defaultValue={r.item} maxLength={300} aria-label={`Make, model or service of equipment group ${i + 1}`} className={cell} />
                      </td>
                      <td>
                        <Input id={`assetQty-${r.key}`} name="assetQty" type="number" min={1} max={1000000} defaultValue={r.quantity} aria-label={`Quantity of equipment group ${i + 1}`} className={cell} />
                      </td>
                      <td>
                        <Input id={`assetSerials-${r.key}`} name="assetSerials" defaultValue={r.serials} maxLength={4000} aria-label={`Serial numbers of equipment group ${i + 1}`} className={cell} />
                      </td>
                      <td>
                        <button
                          type="button"
                          aria-label={`Remove equipment group ${i + 1}`}
                          onClick={() => {
                            setRows((all) => all.filter((x) => x.key !== r.key));
                            // The row is gone from the form only after this draw.
                            window.setTimeout(sync, 0);
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-sd-muted hover:bg-slate-100 hover:text-red-600"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[0.8125rem] text-sd-muted">No equipment listed.</p>
          )}
          <FieldError name="assets" />
          <Button
            type="button"
            variant="secondary"
            className="mt-3"
            onClick={() => {
              const key = nextKey.current++;
              setRows((all) => [...all, { key, siteId: "", system: "", item: "", quantity: "1", serials: "" }]);
            }}
          >
            Add equipment group
          </Button>
        </Part>

        <Part title="Service scope">
          <div className={grid}>
            <F label="Spare parts" name="spareParts" required>
              <Select name="spareParts" options={Object.entries(SPARES_COVER).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.spareParts} required />
            </F>
            <F label="Labour and travel" name="labourTravel" required>
              <Select name="labourTravel" options={Object.entries(LABOUR_COVER).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.labourTravel} required />
            </F>
            <F label="Included services" name="includedServices" required hint="The customer can read this in the portal.">
              <Textarea name="includedServices" rows={4} defaultValue={values.includedServices} required maxLength={4000} />
            </F>
            <F label="Exclusions and limitations" name="exclusions" required hint="The customer can read this in the portal.">
              <Textarea name="exclusions" rows={4} defaultValue={values.exclusions} required maxLength={4000} />
            </F>
            <F label="Other scope notes" name="description" className="sm:col-span-2">
              <Textarea name="description" rows={3} defaultValue={values.description} maxLength={10000} />
            </F>
          </div>
        </Part>
      </section>

      {/* Step 3 */}
      <section data-step={3} hidden={step !== 3} aria-label={STEPS[2]} className="space-y-4">
        <Part title="Support">
          <div className={grid}>
            <F label="Support hours" name="supportHours" required hint="The hours the response and resolution times below are counted in.">
              <Select name="supportHours" options={Object.entries(SUPPORT_HOURS).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.supportHours} required />
            </F>
            <F label="Service time zone" name="serviceTimeZone" required hint="Such as Asia/Kolkata.">
              <Input name="serviceTimeZone" defaultValue={values.serviceTimeZone} required maxLength={60} />
            </F>
            <F label="Ticket intake" name="ticketIntake" required hint="How the customer raises a request.">
              <Select name="ticketIntake" options={Object.entries(TICKET_INTAKE).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.ticketIntake} required />
            </F>
            <F label="Uptime target (%)" name="uptimeTarget" hint="Recorded and shown on the contract. The desk does not measure uptime.">
              <Input name="uptimeTarget" inputMode="decimal" defaultValue={values.uptimeTarget} maxLength={10} placeholder="99.5" />
            </F>
            <F label="Escalation contacts and triggers" name="escalationNotes" required>
              <Textarea name="escalationNotes" rows={4} defaultValue={values.escalationNotes} required maxLength={4000} />
            </F>
            <F label="SLA exceptions and service credits" name="slaExceptions">
              <Textarea name="slaExceptions" rows={4} defaultValue={values.slaExceptions} maxLength={4000} />
            </F>
          </div>
        </Part>
        <Part title="Priority targets" about="Minutes from the request's creation, counted within the support hours. A row left empty promises nothing for that priority.">
          <div className="overflow-x-auto" data-contract-targets>
            <table className="w-full min-w-[19rem] border-separate border-spacing-x-1 border-spacing-y-1">
              <thead>
                <tr>
                  <th className={th}>Priority</th>
                  <th className={th}>Response (min)</th>
                  <th className={th}>On site (min)</th>
                  <th className={th}>Resolution (min)</th>
                </tr>
              </thead>
              <tbody>
                {targets.map((t) => (
                  <tr key={t.priorityId} data-target-row={t.name}>
                    <th scope="row" className="px-2 text-left text-[0.875rem] font-semibold text-sd-title">
                      {t.name}
                      <input type="hidden" name="targetPriority" value={t.priorityId} />
                    </th>
                    <td>
                      <Input id={`targetResponse-${t.priorityId}`} name="targetResponse" type="number" min={1} max={5256000} defaultValue={t.response} aria-label={`Response minutes for ${t.name}`} className={cell} />
                    </td>
                    <td>
                      <Input id={`targetOnsite-${t.priorityId}`} name="targetOnsite" type="number" min={1} max={5256000} defaultValue={t.onsite} aria-label={`On site minutes for ${t.name}`} className={cell} />
                    </td>
                    <td>
                      <Input id={`targetResolution-${t.priorityId}`} name="targetResolution" type="number" min={1} max={5256000} defaultValue={t.resolution} aria-label={`Resolution minutes for ${t.name}`} className={cell} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <FieldError name="targets" />
          <p className="mt-2 text-xs text-sd-muted">
            Each row is kept as an SLA of this contract, so a request under it with that priority gets these response and resolution due times. The on-site time is recorded here; the desk does not measure it yet.
          </p>
        </Part>
        <Part title="Other SLAs" about="Optional. SLAs made under Setup that this contract also uses, for requests none of the targets above fit. An SLA ticked on any service contract is kept for requests under those contracts.">
          <CheckList id="contract-slas" name="slaIds" label="SLAs" options={slaOptions} defaultValue={slaChosen} empty="No SLAs yet. They are made under Setup." />
          <FieldError name="slaIds" />
        </Part>
      </section>

      {/* Step 4 */}
      <section data-step={4} hidden={step !== 4} aria-label={STEPS[3]} className="space-y-4">
        <Part title="Preventive visits" about="Changing the plan, the dates or the sites plans the visits not yet done again.">
          <div className={grid}>
            <F label="Visit frequency" name="visitPlan" required>
              <Select
                name="visitPlan"
                options={[...Object.entries(VISIT_FREQUENCY).map(([value, f]) => ({ value, label: f.label })), { value: "EVEN", label: "A number a year, spread evenly" }]}
                placeholder="No planned visits"
                defaultValue={values.visitPlan}
                onChange={(e) => setPlan(e.target.value)}
              />
              <FieldError name="visitFrequency" />
            </F>
            <div hidden={plan !== "EVEN"}>
              <F label="Visits a year" name="visitsPerYear" required hint="They are planned evenly over the term.">
                <Input name="visitsPerYear" type="number" min={0} max={52} defaultValue={values.visitsPerYear} required={plan === "EVEN"} />
              </F>
            </div>
            <div hidden={!cycle}>
              <F label="First planned visit" name="firstVisitOn" required hint="The following visits are on the same day of the month.">
                <Input name="firstVisitOn" type="date" defaultValue={values.firstVisitOn} required={Boolean(cycle)} />
              </F>
            </div>
            <div hidden={!cycle}>
              <F label="Visit applies to" name="visitPerSite" required>
                <Select
                  name="visitPerSite"
                  options={[
                    { value: "site", label: "All sites per cycle" },
                    { value: "cycle", label: "One visit per cycle" },
                  ]}
                  defaultValue={values.visitPerSite}
                />
              </F>
            </div>
            <div hidden={!plan}>
              <F label="Service engineer or team" name="visitTeam" required>
                <Input name="visitTeam" defaultValue={values.visitTeam} maxLength={200} required={Boolean(plan)} />
              </F>
            </div>
            <div hidden={!plan} className="sm:col-span-2">
              <F label="Checklist and sign-off" name="visitChecklist">
                <Textarea name="visitChecklist" rows={3} defaultValue={values.visitChecklist} maxLength={4000} />
              </F>
            </div>
          </div>
          {plan ? (
            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-[0.8125rem] text-sd-text" data-visit-plan>
              {cycle ? (
                <>
                  <p className="font-semibold text-sd-title">
                    {cycles.length} {cycles.length === 1 ? "cycle" : "cycles"} · {cycleVisits} planned site {cycleVisits === 1 ? "visit" : "visits"}
                  </p>
                  {cycles.length ? <p className="mt-1">{cycles.slice(0, 24).map(dayWords).join(", ")}{cycles.length > 24 ? ` and ${cycles.length - 24} more` : ""}</p> : <p className="mt-1 text-sd-muted">Enter the first planned visit, inside the term.</p>}
                </>
              ) : (
                <p className="font-semibold text-sd-title">
                  {evenVisits} planned {evenVisits === 1 ? "visit" : "visits"}, spread evenly over the term
                </p>
              )}
            </div>
          ) : null}
        </Part>
        <div hidden={kind !== "OM"}>
          <Part title="O&M staffing" about="Recorded and shown on the contract.">
            <div className={grid}>
              <F label="Engineers per shift" name="engineersPerShift" required>
                <Input name="engineersPerShift" type="number" min={0} max={1000} defaultValue={values.engineersPerShift} required={kind === "OM"} />
              </F>
              <F label="Shifts per day" name="shiftsPerDay" required>
                <Input name="shiftsPerDay" type="number" min={0} max={24} defaultValue={values.shiftsPerDay} required={kind === "OM"} />
              </F>
              <F label="Duty roster and backup" name="roster" required className="sm:col-span-2">
                <Textarea name="roster" rows={3} defaultValue={values.roster} maxLength={4000} required={kind === "OM"} />
              </F>
            </div>
          </Part>
        </div>
        {kind !== "OM" ? <p className="text-xs text-sd-muted">Shift staffing is asked for an O&M contract (step 1).</p> : null}
      </section>

      {/* Step 5 */}
      <section data-step={5} hidden={step !== 5} aria-label={STEPS[4]} className="space-y-4">
        <Part title="Billing">
          <div className={grid}>
            <F label="Full-term value before tax" name="value" required hint={`In ${currency}, for the whole term.`}>
              <Input name="value" inputMode="decimal" defaultValue={values.value} required maxLength={30} />
            </F>
            <F label="GST rate (%)" name="gstRate" required>
              <Input name="gstRate" inputMode="decimal" defaultValue={values.gstRate} required maxLength={10} />
            </F>
            <F label="Billing frequency" name="billing" required>
              <Select name="billing" options={Object.entries(SERVICE_BILLING).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.billing} required />
            </F>
            <F label="Invoice timing" name="invoiceTiming" required>
              <Select name="invoiceTiming" options={Object.entries(INVOICE_TIMING).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.invoiceTiming} required />
            </F>
            <F label="Payment due in days" name="paymentDays" required>
              <Input name="paymentDays" type="number" min={0} max={3650} defaultValue={values.paymentDays} required />
            </F>
            <F label="Billing instructions" name="billingNotes">
              <Textarea name="billingNotes" rows={2} defaultValue={values.billingNotes} maxLength={4000} />
            </F>
          </div>
          <dl className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 text-[0.8125rem] sm:grid-cols-2" data-contract-tax>
            <div>
              <dt className="text-sd-muted">GST amount</dt>
              <dd className="font-semibold text-sd-title" suppressHydrationWarning>
                {money(taxed?.tax)}
              </dd>
            </div>
            <div>
              <dt className="text-sd-muted">Total including GST</dt>
              <dd className="font-semibold text-sd-title" suppressHydrationWarning>
                {money(taxed?.total)}
              </dd>
            </div>
          </dl>
        </Part>
        <Part title="Renewal">
          <div className={grid}>
            <F label="Renewal method" name="renewalMethod" required>
              <Select name="renewalMethod" options={Object.entries(RENEWAL_METHOD).map(([value, label]) => ({ value, label }))} placeholder="— Choose —" defaultValue={values.renewalMethod} required />
            </F>
            <F label="Renewal owner" name="renewalOwnerId" required hint="Hears, with the contract owner, when it is about to end.">
              <Select name="renewalOwnerId" options={technicians} placeholder="— Choose —" defaultValue={values.renewalOwnerId} required />
            </F>
            <F label="Notice period in days" name="noticeDays" required>
              <Input name="noticeDays" type="number" min={0} max={3650} defaultValue={values.noticeDays} required />
            </F>
            <F label="Reminder days before expiry" name="notifyDaysBefore" required hint="From then on it shows as Ending soon, and its owners are told once.">
              <Input name="notifyDaysBefore" type="number" min={0} max={365} defaultValue={values.notifyDaysBefore} required />
            </F>
            <F label="Renewal and handover notes" name="renewalNotes" className="sm:col-span-2">
              <Textarea name="renewalNotes" rows={3} defaultValue={values.renewalNotes} maxLength={4000} />
            </F>
          </div>
          <dl className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 text-[0.8125rem] sm:grid-cols-2" data-contract-renewal-dates>
            <div>
              <dt className="text-sd-muted">Reminder date</dt>
              <dd className="font-semibold text-sd-title">{remindOn ? dayWords(remindOn) : "—"}</dd>
            </div>
            <div>
              <dt className="text-sd-muted">Notice deadline</dt>
              <dd className="font-semibold text-sd-title">{noticeBy ? dayWords(noticeBy) : "—"}</dd>
            </div>
          </dl>
        </Part>
      </section>

      {/* Step 6 */}
      <section data-step={6} hidden={step !== 6} aria-label={STEPS[5]} className="space-y-4" data-contract-review>
        <ReviewPart
          title={STEPS[0]}
          step={1}
          onEdit={edit}
          rows={[
            ["Contract type", KIND_SHORT[kind as ServiceContractKind] ?? ""],
            ["Customer", customerName],
            ["Name", one(snap, "name")],
            ["Contract owner", person(one(snap, "ownerId"))],
            ["Customer contact", [one(snap, "contactName"), one(snap, "contactEmail"), one(snap, "contactPhone")].filter(Boolean).join(", ")],
            ["PO or agreement reference", one(snap, "customerRef")],
            ["Contract number", one(snap, "contractNo")],
            ["Agreement link", one(snap, "agreementUrl")],
            ["Term", start && end ? `${dayWords(start)} to ${dayWords(end)}${days ? ` (${days} days)` : ""}` : ""],
          ]}
        />
        <ReviewPart
          title={STEPS[1]}
          step={2}
          onEdit={edit}
          rows={[
            ["Covered sites", reviewSites],
            ["Covered assets", reviewAssets.join("\n")],
            ["Spare parts", pick(SPARES_COVER, one(snap, "spareParts"))],
            ["Labour and travel", pick(LABOUR_COVER, one(snap, "labourTravel"))],
            ["Included services", one(snap, "includedServices")],
            ["Exclusions and limitations", one(snap, "exclusions")],
            ["Other scope notes", one(snap, "description")],
          ]}
        />
        <ReviewPart
          title={STEPS[2]}
          step={3}
          onEdit={edit}
          rows={[
            ["Support hours", pick(SUPPORT_HOURS, one(snap, "supportHours"))],
            ["Service time zone", one(snap, "serviceTimeZone")],
            ["Ticket intake", pick(TICKET_INTAKE, one(snap, "ticketIntake"))],
            ["Uptime target", one(snap, "uptimeTarget") ? `${one(snap, "uptimeTarget")}%` : ""],
            ["Priority targets", reviewTargets.join("\n")],
            ["Other SLAs", (snap.slaIds ?? []).map((id) => slaOptions.find((o) => o.value === id)?.label ?? "").filter(Boolean).join("\n")],
            ["Escalation contacts and triggers", one(snap, "escalationNotes")],
            ["SLA exceptions and service credits", one(snap, "slaExceptions")],
          ]}
        />
        <ReviewPart
          title={STEPS[3]}
          step={4}
          onEdit={edit}
          rows={[
            ["Visit frequency", cycle ? cycle.label : plan === "EVEN" ? `${one(snap, "visitsPerYear") || 0} a year, spread evenly` : "No planned visits"],
            ...(cycle
              ? ([
                  ["First planned visit", first ? dayWords(first) : ""],
                  ["Visit applies to", perSite ? "All sites per cycle" : "One visit per cycle"],
                  ["Planned", `${cycles.length} ${cycles.length === 1 ? "cycle" : "cycles"} · ${cycleVisits} planned site ${cycleVisits === 1 ? "visit" : "visits"}${cycles.length ? `\n${cycles.slice(0, 24).map(dayWords).join(", ")}` : ""}`],
                ] as [string, ReactNode][])
              : []),
            ...(plan
              ? ([
                  ["Service engineer or team", one(snap, "visitTeam")],
                  ["Checklist and sign-off", one(snap, "visitChecklist")],
                ] as [string, ReactNode][])
              : []),
            ...(kind === "OM"
              ? ([
                  ["Engineers per shift", one(snap, "engineersPerShift")],
                  ["Shifts per day", one(snap, "shiftsPerDay")],
                  ["Duty roster and backup", one(snap, "roster")],
                ] as [string, ReactNode][])
              : []),
          ]}
        />
        <ReviewPart
          title={STEPS[4]}
          step={5}
          onEdit={edit}
          rows={[
            ["Full-term value before tax", <span key="v" suppressHydrationWarning>{money(value)}</span>],
            ["GST", <span key="g" suppressHydrationWarning>{one(snap, "gstRate") ? `${one(snap, "gstRate")}% · ${money(taxed?.tax)}` : ""}</span>],
            ["Total including GST", <span key="t" suppressHydrationWarning>{money(taxed?.total)}</span>],
            ["Billing", [pick(SERVICE_BILLING, one(snap, "billing")), pick(INVOICE_TIMING, one(snap, "invoiceTiming")).toLowerCase()].filter(Boolean).join(", ")],
            ["Payment due", one(snap, "paymentDays") ? `${one(snap, "paymentDays")} days` : ""],
            ["Billing instructions", one(snap, "billingNotes")],
            ["Renewal method", pick(RENEWAL_METHOD, one(snap, "renewalMethod"))],
            ["Renewal owner", person(one(snap, "renewalOwnerId"))],
            ["Notice period", one(snap, "noticeDays") ? `${one(snap, "noticeDays")} days${noticeBy ? ` (notice by ${dayWords(noticeBy)})` : ""}` : ""],
            ["Reminder", one(snap, "notifyDaysBefore") ? `${one(snap, "notifyDaysBefore")} days before expiry${remindOn ? ` (${dayWords(remindOn)})` : ""}` : ""],
            ["Renewal and handover notes", one(snap, "renewalNotes")],
          ]}
        />
      </section>

      <FormMessages />
      <div className={cx("flex-wrap items-center gap-2", canEdit ? "flex" : "hidden")} data-wizard-bar>
        {step > 1 ? (
          <Button type="button" variant="secondary" onClick={() => go(step - 1)}>
            Back
          </Button>
        ) : null}
        {step < 6 ? (
          <Button type="button" variant={isNew ? "primary" : "secondary"} onClick={next}>
            Next
          </Button>
        ) : null}
        {canEdit && (step === 6 || !isNew) ? (
          <span
            onClickCapture={(e) => {
              if (!checkAll()) e.preventDefault();
            }}
          >
            <SubmitButton label={isNew ? "Add contract" : "Save"} />
          </span>
        ) : null}
        <span className="ml-auto text-xs text-sd-muted">
          Step {step} of 6
        </span>
      </div>
    </div>
  );
}
