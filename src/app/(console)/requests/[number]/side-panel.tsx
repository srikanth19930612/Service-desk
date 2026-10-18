import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, Select } from "@/components/ui";
import type { RequestOptions } from "@/lib/requests/options";
import { isOverdueNow } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import type { SettingValue } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { link, mergeInto, quickUpdate, unlink } from "./actions";
import type { RequestDetail } from "./detail-data";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

export function SidePanel({
  request,
  options,
  canEdit,
  settings,
  previous,
}: {
  previous: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; createdAt: Date; status: { name: string } }[];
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
      {canEdit ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Properties</h2>
          <ActionForm action={quickUpdate.bind(null, request.id)} submitLabel="Update" className="space-y-3">
            <Field label="Status" name="statusId">
              <Select name="statusId" options={options.status} defaultValue={request.statusId} />
              <FieldError name="statusId" />
            </Field>
            <Field label="Priority" name="priorityId">
              <Select name="priorityId" options={options.priority} placeholder="— None —" defaultValue={request.priorityId ?? ""} />
            </Field>
            <Field label="Group" name="groupId">
              <Select name="groupId" options={options.group} placeholder="— None —" defaultValue={request.groupId ?? ""} />
            </Field>
            <Field label="Technician" name="technicianId">
              <Select name="technicianId" options={technicians} placeholder="— Unassigned —" defaultValue={request.technicianId ?? ""} />
            </Field>
            <FieldError name="resolution" />
          </ActionForm>
        </Card>
      ) : null}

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
          <div className="font-medium">{request.requester.name}</div>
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
        <h2 className="mb-1 text-sm font-semibold">Linked requests</h2>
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
