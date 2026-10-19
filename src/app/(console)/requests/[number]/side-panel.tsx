import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input } from "@/components/ui";
import type { RequestOptions } from "@/lib/requests/options";
import { isOverdueNow } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import type { SettingValue } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { link, linkContractAction, linkReleaseAction, mergeInto, quickUpdate, unlink, unlinkContractAction, unlinkReleaseAction } from "./actions";
import type { RequestAssociations, RequestDetail } from "./detail-data";
import { AcknowledgeBox } from "@/components/acknowledge-box";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

/** One property row: the label on the left, the value in bold, as the reference lays them out. */
function Prop({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] items-center gap-x-3 border-b border-sd-border py-2 text-[13px] last:border-0">
      <span className="text-sd-muted">{label}</span>
      <span className="min-w-0 font-semibold text-slate-800">{children}</span>
    </div>
  );
}

const inlineSelect = "block w-full rounded border border-transparent bg-transparent py-0.5 pl-1 pr-6 text-[13px] font-semibold text-slate-800 hover:border-sd-input focus:border-indigo-500 focus:outline-none";

/** "2h 15m" since a due date passed. */
function delay(due: Date, now: Date) {
  const mins = Math.max(1, Math.round((now.getTime() - due.getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

export function SidePanel({
  request,
  options,
  canEdit,
  settings,
  previous,
  summary,
  prefixes,
  associations,
  askAcknowledgement = false,
}: {
  /** Closure rule: ask whether the requester accepted the fix when completing. */
  askAcknowledgement?: boolean;
  /** Record prefixes for releases and contracts, as set in Setup. */
  prefixes: { release: string; contract: string };
  associations: RequestAssociations;
  previous: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; createdAt: Date; status: { name: string } }[];
  /** "done/total" for tasks and checklists, and how many reminders. */
  summary: { tasks: string; checklists: string; reminders: number };
  request: RequestDetail;
  options: RequestOptions;
  canEdit: boolean;
  settings: SettingValue<"requests">;
}) {
  const tz = request.site?.timeZone;
  const now = new Date();
  const technicians = request.groupId
    ? options.technician.filter((t) => t.groups.includes(request.groupId!) || t.value === request.technicianId)
    : options.technician;
  const links = [
    ...request.linksFrom.map((l) => ({ ...l.to, comment: l.comment })),
    ...request.linksTo.map((l) => ({ ...l.from, comment: l.comment })),
  ];

  return (
    <aside className="space-y-4">
      <Card className="overflow-hidden">
        <h2 className="border-b border-sd-border px-4 py-2.5 text-[15px] font-semibold text-sd-title">Properties</h2>
        <div className="px-4 py-1">
          <Prop label="Request ID">{formatRef(request, settings)}</Prop>
          {canEdit ? (
            <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Update" className="space-y-0">
              <Prop label="Status">
                <select name="statusId" aria-label="Status" defaultValue={request.statusId} className={inlineSelect}>
                  {options.status.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <FieldError name="statusId" />
              </Prop>
              <Prop label="Priority">
                <select name="priorityId" aria-label="Priority" defaultValue={request.priorityId ?? ""} className={inlineSelect}>
                  <option value="">— None —</option>
                  {options.priority.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Prop>
              <Prop label="Technician">
                <select name="technicianId" aria-label="Technician" defaultValue={request.technicianId ?? ""} className={inlineSelect}>
                  <option value="">— Unassigned —</option>
                  {technicians.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Prop>
              <Prop label="Group">
                <select name="groupId" aria-label="Group" defaultValue={request.groupId ?? ""} className={inlineSelect}>
                  <option value="">— None —</option>
                  {options.group.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </Prop>
              <FieldError name="resolution" />
              <AcknowledgeBox show={askAcknowledgement} id="panel-ack" />
              {settings.statusChangeReason !== "NONE" ? (
                <div className="py-2">
                  <label htmlFor="panel-reason" className="block text-[12px] text-sd-muted">
                    Reason for a status change{settings.statusReasonRequired ? " *" : ""}
                  </label>
                  <input id="panel-reason" name="reason" maxLength={500} className="mt-1 h-[28px] w-full rounded border border-sd-input px-2 text-[13px]" />
                  <FieldError name="reason" />
                </div>
              ) : null}
            </ActionForm>
          ) : (
            <>
              <Prop label="Status">{request.status.name}</Prop>
              <Prop label="Priority">{request.priority?.name ?? "—"}</Prop>
              <Prop label="Technician">{request.technician?.name ?? "Unassigned"}</Prop>
              <Prop label="Group">{request.group?.name ?? "—"}</Prop>
            </>
          )}
          <Prop label="Site">{request.site?.name ?? "—"}</Prop>
          <Prop label="Category">{[request.category?.name, request.subCategory?.name, request.item?.name].filter(Boolean).join(" › ") || "—"}</Prop>
          <Prop label="Template">{request.template?.name ?? "—"}</Prop>
          <Prop label="Tasks">{summary.tasks}</Prop>
          <Prop label="Checklists">{summary.checklists}</Prop>
          <Prop label="Reminders">{summary.reminders}</Prop>
          <Prop label="Approval status">{request.approvalStatus === "NOT_CONFIGURED" ? "Not configured" : request.approvalStatus.toLowerCase().replace(/^./, (c) => c.toUpperCase())}</Prop>
          <Prop label="Attachments">{request.attachments.length}</Prop>
          <Prop label="Due by">
            {request.resolutionDueAt ? (
              isOverdueNow(request, now) ? (
                <span className="text-red-700">Delayed by {delay(request.resolutionDueAt, now)}</span>
              ) : (
                formatDateTime(request.resolutionDueAt, tz)
              )
            ) : (
              "—"
            )}
          </Prop>
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 text-sm font-semibold">Service level</h2>
        <Row label="SLA">{request.sla?.name ?? "None"}</Row>
        <Row label="Response due">
          {request.firstRespondedAt ? (
            <span className="text-green-700">Responded {formatDateTime(request.firstRespondedAt, tz)}</span>
          ) : request.responseDueAt ? (
            <span className={request.isResponseOverdue || request.responseDueAt < now ? "text-red-700" : ""}>{formatDateTime(request.responseDueAt, tz)}</span>
          ) : (
            "—"
          )}
        </Row>
        <Row label="Resolution due">
          {request.resolutionDueAt ? (
            <span className={isOverdueNow(request, now) ? "font-medium text-red-700" : ""}>{formatDateTime(request.resolutionDueAt, tz)}</span>
          ) : (
            "—"
          )}
        </Row>
        {request.slaPausedAt && request.status.statusType !== "COMPLETED" ? <Row label="Paused since">{formatDateTime(request.slaPausedAt, tz)}</Row> : null}
        {request.resolvedAt ? <Row label="Resolved">{formatDateTime(request.resolvedAt, tz)}</Row> : null}
        {request.closedAt ? <Row label="Closed">{formatDateTime(request.closedAt, tz)}</Row> : null}
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 text-sm font-semibold">Requester</h2>
        <div className="text-sm">
          <div className="font-medium">
            {request.requester.name}
            {request.requester.isVip ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">VIP</span> : null}
          </div>
          <a href={`mailto:${request.requester.email}`} className="text-indigo-700 hover:underline">
            {request.requester.email}
          </a>
          {request.requester.phone ? <div>{request.requester.phone}</div> : null}
          {request.requester.mobile ? <div>{request.requester.mobile}</div> : null}
          {request.requester.jobTitle ? <div className="text-slate-500">{request.requester.jobTitle}</div> : null}
          <div className="text-slate-500">{[request.requester.department?.name, request.requester.site?.name].filter(Boolean).join(" · ")}</div>
          <Link href={`/requests?view=all&q=${encodeURIComponent(request.requester.email)}`} className="mt-1 inline-block text-xs text-indigo-700 hover:underline">
            Previous requests
          </Link>
        </div>
        <div className="mt-2">
          <RecordFieldValues module="USER" values={request.requester.customFields} />
        </div>
      </Card>

      {request.attachments.length ? (
        <Card className="p-4">
          <h2 className="mb-1 text-sm font-semibold">Attachments</h2>
          <ul className="space-y-1 text-sm">
            {request.attachments.map((a) => (
              <li key={a.id}>
                <a href={`/attachments/${a.id}`} className="text-indigo-700 hover:underline">
                  {a.fileName}
                </a>{" "}
                <span className="text-xs text-slate-400">{formatSize(a.size)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="p-4">
        <h2 className="mb-1 text-[15px] font-semibold text-sd-title">Associations</h2>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Linked requests</h3>
        {links.length === 0 ? <p className="text-sm text-slate-500">None.</p> : null}
        <ul className="space-y-1 text-sm">
          {links.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-2">
              <span>
                <Link href={`/requests/${l.number}`} className="text-indigo-700 hover:underline">
                  {formatRef(l, settings)}
                </Link>{" "}
                {l.subject} <span className="text-xs text-slate-400">({l.status.name})</span>
              </span>
              {canEdit ? <ConfirmButton action={unlink.bind(null, request.id, l.id)} label="✕" variant="ghost" /> : null}
            </li>
          ))}
        </ul>
        {canEdit ? (
          <>
            <ActionForm action={link.bind(null, request.id)} submitLabel="Link" className="mt-3 space-y-2">
              <Field label="Request number" name="number">
                <Input name="number" placeholder="e.g. 42" />
                <FieldError name="number" />
              </Field>
            </ActionForm>
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-slate-600">Merge other requests into this one</summary>
              <ActionForm action={mergeInto.bind(null, request.id)} submitLabel="Merge" className="mt-2 space-y-2">
                <Field label="Numbers (comma separated)" name="numbers" hint="They are closed and point to this request.">
                  <Input name="numbers" />
                  <FieldError name="numbers" />
                </Field>
              </ActionForm>
            </details>
          </>
        ) : null}

        {associations.releases ? (
          <>
            <h3 className="mt-4 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Releases</h3>
            {associations.releases.length === 0 ? <p className="text-sm text-slate-500">None.</p> : null}
            <ul className="space-y-1 text-sm" aria-label="Associated releases">
              {associations.releases.map((l) => (
                <li key={l.releaseId} className="flex items-start justify-between gap-2">
                  <span>
                    <Link href={`/releases/${l.release.number}`} className="text-indigo-700 hover:underline">
                      {prefixes.release}
                      {l.release.number}
                    </Link>{" "}
                    {l.release.title} <span className="text-xs text-slate-400">({l.release.status.name})</span>
                  </span>
                  {canEdit ? <ConfirmButton action={unlinkReleaseAction.bind(null, request.id, l.releaseId)} label="✕" variant="ghost" ariaLabel={`Unlink release ${prefixes.release}${l.release.number}`} /> : null}
                </li>
              ))}
            </ul>
            {canEdit ? (
              <ActionForm action={linkReleaseAction.bind(null, request.id)} submitLabel="Add release" className="mt-2 space-y-2">
                <Field label="Release number" name="release" id="assoc-release">
                  <Input id="assoc-release" name="release" placeholder={`e.g. ${prefixes.release}4`} />
                  <FieldError name="release" />
                </Field>
              </ActionForm>
            ) : null}

          </>
        ) : null}
        {associations.contracts ? (
          <>
            <h3 className="mt-4 mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Contracts invoked</h3>
            {associations.contracts.length === 0 ? <p className="text-sm text-slate-500">None.</p> : null}
            <ul className="space-y-1 text-sm" aria-label="Contracts invoked">
              {associations.contracts.map((l) => (
                <li key={l.contractId} className="flex items-start justify-between gap-2">
                  <span>
                    <Link href={`/contracts/${l.contractId}`} className="text-indigo-700 hover:underline">
                      {prefixes.contract}
                      {l.contract.number}
                    </Link>{" "}
                    {l.contract.name}{" "}
                    <span className="text-xs text-slate-400">({l.contract.endDate ? `ends ${formatDateTime(l.contract.endDate, tz).split(",")[0]}` : "no end date"})</span>
                  </span>
                  {canEdit ? <ConfirmButton action={unlinkContractAction.bind(null, request.id, l.contractId)} label="✕" variant="ghost" ariaLabel={`Unlink contract ${prefixes.contract}${l.contract.number}`} /> : null}
                </li>
              ))}
            </ul>
            {canEdit ? (
              <ActionForm action={linkContractAction.bind(null, request.id)} submitLabel="Add contract" className="mt-2 space-y-2">
                <Field label="Contract number" name="contract" id="assoc-contract">
                  <Input id="assoc-contract" name="contract" placeholder={`e.g. ${prefixes.contract}3`} />
                  <FieldError name="contract" />
                </Field>
              </ActionForm>
            ) : null}
          </>
        ) : null}
      </Card>

      <Card className="p-4">
        <h2 className="mb-1 text-sm font-semibold">Previous requests from {request.requester.name}</h2>
        {previous.length === 0 ? <p className="text-sm text-slate-500">None.</p> : null}
        <ul className="space-y-1 text-sm" aria-label="Previous requests">
          {previous.map((p) => (
            <li key={p.id}>
              <Link href={`/requests/${p.number}`} className="text-indigo-700 hover:underline">
                {formatRef(p, settings)}
              </Link>{" "}
              {p.subject}{" "}
              <span className="text-xs text-slate-400">
                ({p.status.name}, {formatDateTime(p.createdAt, tz)})
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </aside>
  );
}
