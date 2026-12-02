// Phase 207: a change's Downtime schedule on its Planning tab, as the reference has it (Planning >
// Schedule): Description, Downtime type, Scheduled start, Scheduled end and Associated release, with
// Add downtime. It lists the change's downtime window from its own form (edited there), the
// change's own downtimes (added, edited and deleted here, with their CIs and services affected), and
// the downtimes of releases that name this change (kept on the release).
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Field, Input, Select, Table, Td } from "@/components/ui";
import { deleteChangeDowntimeAction, saveChangeDowntimeAction } from "@/app/(console)/changes/actions";
import { ciChoiceLabel, downtimeCiChoices } from "@/lib/cmdb/downtime-cis";
import { db } from "@/lib/db";
import { toLocalInput } from "@/lib/local-time";
import { releaseWhereFor } from "@/lib/releases/scope";
import type { ScopedUser } from "@/lib/requests/scope";
import { formatDateTime } from "@/lib/time";

const multi = "mt-1 block w-full rounded border border-sd-input bg-white px-2 py-1 text-[0.8667rem] leading-5 text-sd-text focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-200";

export async function ChangeDowntimes({ changeId, canEdit, user, releasePrefix }: { changeId: string; canEdit: boolean; user: ScopedUser; releasePrefix: string }) {
  const rScope = releaseWhereFor(user, "view");
  const [change, own, fromReleases, types, cis] = await Promise.all([
    db.change.findUnique({ where: { id: changeId }, select: { downtimeStart: true, downtimeEnd: true, downtimeType: { select: { name: true } } } }),
    db.ciDowntime.findMany({ where: { changeId }, orderBy: { scheduledStart: "asc" }, include: { type: { select: { name: true } }, cis: { include: { ci: { select: { id: true, name: true, isDeleted: true } } } } } }),
    // Releases' downtimes that name this change, among the releases the person may see.
    rScope
      ? db.ciDowntimeChange.findMany({
          where: { changeId, downtime: { release: { AND: [rScope, { isDeleted: false }] } } },
          include: { downtime: { include: { type: { select: { name: true } }, release: { select: { number: true } } } } },
          orderBy: { downtime: { scheduledStart: "asc" } },
        })
      : [],
    db.downtimeType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.changeCi.findMany({ where: { changeId, ci: { isDeleted: false } }, select: { ci: { select: { id: true, name: true } } }, orderBy: { ci: { name: "asc" } } }),
  ]);
  const when = (d: Date | null | undefined) => (d ? formatDateTime(d) : "—");
  const typeOpts = types.map((t) => ({ value: t.id, label: t.name }));
  // Phase 315: the change's CIs, then those the downtime still covers that are no longer the change's
  // or are in the trash, marked; the save keeps them until unticked.
  const changeCis = cis.map(({ ci }) => ci);
  const choicesFor = (d?: (typeof own)[number]) => downtimeCiChoices(changeCis, d ? d.cis.map((l) => l.ci) : [], "change");
  const fields = (idp: string, d?: (typeof own)[number]) => {
    const choices = choicesFor(d);
    return (
    <>
      <div className="sm:col-span-2">
        <Field label="Description" name="description" id={`${idp}description`}>
          <Input id={`${idp}description`} name="description" defaultValue={d?.description ?? ""} />
          <FieldError name="description" />
        </Field>
      </div>
      <Field label="Downtime type" name="typeId" id={`${idp}type`}>
        <Select id={`${idp}type`} name="typeId" options={typeOpts} placeholder="— None —" defaultValue={d?.typeId ?? ""} />
        <FieldError name="typeId" />
      </Field>
      <Field label="Services affected" name="servicesAffected" id={`${idp}services`}>
        <Input id={`${idp}services`} name="servicesAffected" maxLength={2000} defaultValue={d?.servicesAffected ?? ""} />
        <FieldError name="servicesAffected" />
      </Field>
      <Field label="Scheduled start" name="scheduledStart" id={`${idp}start`}>
        <Input id={`${idp}start`} name="scheduledStart" type="datetime-local" defaultValue={toLocalInput(d?.scheduledStart)} />
        <FieldError name="scheduledStart" />
      </Field>
      <Field label="Scheduled end" name="scheduledEnd" id={`${idp}end`}>
        <Input id={`${idp}end`} name="scheduledEnd" type="datetime-local" defaultValue={toLocalInput(d?.scheduledEnd)} />
        <FieldError name="scheduledEnd" />
      </Field>
      <div className="sm:col-span-2">
        <Field label="CIs involved" name="ciIds" id={`${idp}cis`} hint={choices.length ? "Among the change's CIs. Hold Ctrl (Cmd on a Mac) to pick several." : "The change has no CIs yet (CIs and impact)."}>
          <select id={`${idp}cis`} name="ciIds" multiple defaultValue={d ? d.cis.map((l) => l.ci.id) : []} size={Math.min(5, Math.max(2, choices.length))} className={multi}>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {ciChoiceLabel(c)}
              </option>
            ))}
          </select>
          <FieldError name="ciIds" />
        </Field>
      </div>
    </>
    );
  };
  return (
    <section aria-label="Downtime schedule" className="mt-6 space-y-3 border-t border-sd-border pt-4">
      <h3 className="text-[0.9333rem] font-medium text-sd-title">Downtime schedule</h3>
      <Table head={["Description", "Downtime type", "Scheduled start", "Scheduled end", "Associated release", ""]} empty="No downtime planned.">
        {change?.downtimeStart ? (
          <tr data-downtime="form">
            <Td>
              The change&apos;s downtime window
              <span className="block text-xs text-sd-muted">From the change&apos;s own form (Edit)</span>
            </Td>
            <Td>{change.downtimeType?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">{when(change.downtimeStart)}</Td>
            <Td className="whitespace-nowrap">{when(change.downtimeEnd)}</Td>
            <Td>—</Td>
            <Td />
          </tr>
        ) : null}
        {own.map((d) => (
          <tr key={d.id} data-downtime="own">
            <Td>
              {d.description}
              {d.servicesAffected || d.cis.length ? (
                <span className="block text-xs text-sd-muted">
                  {[d.servicesAffected ? `Services: ${d.servicesAffected}` : null, d.cis.length ? `CIs: ${choicesFor(d).filter((c) => d.cis.some((l) => l.ci.id === c.id)).map(ciChoiceLabel).join(", ")}` : null].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </Td>
            <Td>{d.type?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">{when(d.scheduledStart)}</Td>
            <Td className="whitespace-nowrap">{when(d.scheduledEnd)}</Td>
            <Td>—</Td>
            <Td className="text-right">
              {canEdit ? (
                <div className="flex justify-end gap-2">
                  <details className="text-left">
                    <summary className="cursor-pointer text-sm text-indigo-700">Edit</summary>
                    <ActionForm action={saveChangeDowntimeAction.bind(null, changeId, d.id)} submitLabel="Save downtime" className="mt-2 grid w-[min(36rem,80vw)] gap-3 sm:grid-cols-2">
                      {fields(`cdt-${d.id}-`, d)}
                    </ActionForm>
                  </details>
                  <ConfirmButton action={deleteChangeDowntimeAction.bind(null, changeId, d.id)} label="Delete" variant="ghost" ariaLabel={`Delete downtime ${d.description}`} confirm="Delete this downtime?" />
                </div>
              ) : null}
            </Td>
          </tr>
        ))}
        {fromReleases.map(({ downtime: d }) => (
          <tr key={d.id} data-downtime="release">
            <Td>{d.description}</Td>
            <Td>{d.type?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap">{when(d.scheduledStart)}</Td>
            <Td className="whitespace-nowrap">{when(d.scheduledEnd)}</Td>
            <Td>
              {d.release ? (
                <Link href={`/releases/${d.release.number}?tab=planning`} className="text-indigo-700 hover:underline">
                  {releasePrefix}
                  {d.release.number}
                </Link>
              ) : (
                "—"
              )}
            </Td>
            <Td />
          </tr>
        ))}
      </Table>
      {canEdit ? (
        <details id="add-downtime" className="scroll-mt-16">
          <summary className="cursor-pointer text-sm font-medium text-indigo-700">Add downtime</summary>
          <ActionForm action={saveChangeDowntimeAction.bind(null, changeId, null)} submitLabel="Add downtime" className="mt-2 grid gap-3 sm:grid-cols-2">
            {fields("cdt-new-")}
          </ActionForm>
        </details>
      ) : null}
    </section>
  );
}
