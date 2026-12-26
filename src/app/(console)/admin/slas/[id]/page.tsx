import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { criteriaForEditor } from "@/lib/requests/criteria";
import { UnreadableConditions } from "@/components/unreadable-conditions";
import { loadRequestOptions } from "@/lib/requests/options";
import { withChosenValues } from "@/lib/requests/criteria-chosen";
import { choiceLabel, listedOrChosen } from "@/lib/kept-choices";
import { db } from "@/lib/db";
import { deleteSla, saveSla } from "../actions";

function split(minutes: number | null | undefined) {
  const m = minutes ?? 0;
  return { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60), m: m % 60 };
}

function DurationInputs({ prefix, minutes, label }: { prefix: string; minutes: number | null | undefined; label: string }) {
  const v = split(minutes);
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">{label}</legend>
      <div className="mt-1 flex items-center gap-2 text-sm">
        <input name={`${prefix}Days`} type="number" min={0} defaultValue={v.d} className="w-20 rounded border border-slate-300 px-2 py-1" aria-label={`${label} days`} /> days
        <input name={`${prefix}Hours`} type="number" min={0} max={23} defaultValue={v.h} className="w-20 rounded border border-slate-300 px-2 py-1" aria-label={`${label} hours`} /> hours
        <input name={`${prefix}Minutes`} type="number" min={0} max={59} defaultValue={v.m} className="w-20 rounded border border-slate-300 px-2 py-1" aria-label={`${label} minutes`} /> minutes
      </div>
    </fieldset>
  );
}

export default async function SlaEdit({ params, searchParams }: PageProps<"/admin/slas/[id]">) {
  await requireAdmin("admin.automation");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  const sla = isNew ? null : await db.sla.findUnique({ where: { id }, include: { escalations: true, ownerContract: { select: { id: true, number: true } } } });
  if (!isNew && !sla) notFound();
  // Phase 290: the escalations' people and the SLA's site stay listed (marked) once switched off,
  // so a save keeps them instead of dropping the people and widening the SLA to all sites.
  const chosenPeople = [...new Set((sla?.escalations ?? []).flatMap((e) => [...e.notifyUserIds, ...(e.reassignToId ? [e.reassignToId] : [])]))];
  const [options, people, ownSite] = await Promise.all([
    loadRequestOptions(),
    db.user.findMany({
      where: listedOrChosen({ userType: "TECHNICIAN" as const, isActive: true }, chosenPeople),
      orderBy: { name: "asc" },
      select: { id: true, name: true, isActive: true },
    }),
    sla?.siteId ? db.site.findUnique({ where: { id: sla.siteId }, select: { id: true, name: true, isActive: true } }) : null,
  ]);
  const siteOptions = ownSite && !options.site.some((s) => s.value === ownSite.id) ? [...options.site, { value: ownSite.id, label: choiceLabel(ownSite.name, ownSite.isActive) }] : options.site;
  const kind = sla?.kind ?? (sp.kind === "SERVICE_REQUEST" ? "SERVICE_REQUEST" : "INCIDENT");
  const peopleOptions = people.map((p) => ({ value: p.id, label: choiceLabel(p.name, p.isActive) }));
  const esc = (k: "RESPONSE" | "RESOLUTION", level: number) => sla?.escalations.find((e) => e.kind === k && e.level === level);

  const slots: ["RESPONSE" | "RESOLUTION", number, string][] = [
    ["RESPONSE", 1, "If the first response is late"],
    ["RESOLUTION", 1, "Resolution escalation level 1"],
    ["RESOLUTION", 2, "Resolution escalation level 2"],
    ["RESOLUTION", 3, "Resolution escalation level 3"],
    ["RESOLUTION", 4, "Resolution escalation level 4"],
  ];

  return (
    <div>
      <PageHeader back={{ href: `/admin/slas?kind=${kind}`, label: "SLAs" }}
        title={isNew ? "New SLA" : sla!.name}
        actions={!isNew && !sla?.ownerContract ? <ConfirmButton action={deleteSla.bind(null, id)} label="Delete" variant="danger" confirm="Delete this SLA?" /> : null}
      />
      {sla?.ownerContract ? (
        <p role="note" data-sla-owner className="mb-4 max-w-4xl rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900">
          Service contract{" "}
          <a href={`/service-contracts/${sla.ownerContract.id}`} className="font-semibold text-indigo-700 underline">
            SC-{sla.ownerContract.number}
          </a>{" "}
          keeps this SLA for one of its priority targets. Its name, condition, times and hours are set on the contract and are written again whenever the contract is saved; it applies to requests under that contract only. Escalations set
          here stay.
        </p>
      ) : null}
      <ActionForm action={saveSla.bind(null, isNew ? null : id)} className="max-w-4xl space-y-6">
        <input type="hidden" name="kind" value={kind} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" name="name">
            <Input name="name" defaultValue={sla?.name} required />
            <FieldError name="name" />
          </Field>
          <Field label="Site" name="siteId">
            <Select name="siteId" options={siteOptions} placeholder="— All sites —" defaultValue={sla?.siteId ?? ""} />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" rows={2} defaultValue={sla?.description ?? undefined} />
          </Field>
          <Field label="Order" name="sortOrder" hint="Lower numbers are checked first.">
            <Input name="sortOrder" type="number" min={0} defaultValue={sla?.sortOrder ?? 0} className="w-28" />
          </Field>
        </div>

        <div>
          <h2 className="mb-2 font-medium">Applies to requests matching</h2>
          <UnreadableConditions items={criteriaForEditor(sla?.criteria).unreadable} />
          <CriteriaEditor name="criteria" initial={criteriaForEditor(sla?.criteria).criteria} options={await withChosenValues(options, criteriaForEditor(sla?.criteria).criteria)} customFields={await criteriaCustomFields()} />
          <FieldError name="criteria" />
        </div>

        <div className="space-y-3">
          <h2 className="font-medium">Targets</h2>
          <DurationInputs prefix="response" minutes={sla?.responseMinutes} label="Respond within (0 = no target)" />
          <DurationInputs prefix="resolution" minutes={sla?.resolutionMinutes ?? 480} label="Resolve within" />
          <FieldError name="resolutionMinutes" />
          <Checkbox name="ignoreOperationalHours" label="Resolve irrespective of operational hours (count every hour of the day)" defaultChecked={sla?.ignoreOperationalHours} />
          <Checkbox name="includeHolidays" label="Including holidays (count holidays as working days)" defaultChecked={sla?.includeHolidays} />
          <Checkbox name="includeWeekends" label="Including weekends (with the option above: count non-working days too)" defaultChecked={sla?.includeWeekends} />
        </div>

        <div className="space-y-3">
          <h2 className="font-medium">Escalations</h2>
          {slots.map(([k, level, title]) => {
            const e = esc(k, level);
            const key = `esc_${k}_${level}`;
            return (
              <details key={key} open={Boolean(e)} className="rounded-lg border border-slate-200 bg-white p-4">
                <summary className="cursor-pointer text-sm font-medium">{title}</summary>
                <div className="mt-3 space-y-3 text-sm">
                  <Checkbox name={`${key}_enabled`} label="Enabled" defaultChecked={Boolean(e)} />
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Escalate</span>
                    <input name={`${key}_minutes`} type="number" min={0} defaultValue={Math.abs(e?.offsetMinutes ?? 0)} className="w-24 rounded border border-slate-300 px-2 py-1" aria-label="Minutes" />
                    <span>minutes</span>
                    <select name={`${key}_when`} defaultValue={(e?.offsetMinutes ?? 0) < 0 ? "before" : "after"} className="rounded border border-slate-300 px-2 py-1" aria-label="Before or after the due time">
                      <option value="before">before</option>
                      <option value="after">after</option>
                    </select>
                    <span>the due time</span>
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <Checkbox name={`${key}_tech`} label="Notify the assigned technician" defaultChecked={e?.notifyTechnician} />
                    <Checkbox name={`${key}_group`} label="Notify the group" defaultChecked={e?.notifyGroup} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-slate-700">Also notify</span>
                      <select name={`${key}_users`} multiple defaultValue={e?.notifyUserIds ?? []} className="mt-1 block h-24 w-full rounded border border-slate-300 px-2 py-1">
                        {peopleOptions.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-slate-700">Reassign to</span>
                      <select name={`${key}_reassign`} defaultValue={e?.toManager ? "manager" : (e?.reassignToId ?? "")} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1">
                        <option value="">— Do not reassign —</option>
                        <option value="manager">The technician&apos;s manager (then the next one up)</option>
                        {peopleOptions.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <FieldError name={key} />
                </div>
              </details>
            );
          })}
        </div>
        <Checkbox name="isActive" label="Active" defaultChecked={sla?.isActive ?? true} />
      </ActionForm>
    </div>
  );
}
