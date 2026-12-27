import { ChevronDown, Paperclip } from "lucide-react";
import Link from "next/link";
import { Children, Fragment, isValidElement, type ComponentProps, type ReactNode } from "react";
import { DEFAULT_REQUEST_LAYOUT, PANEL_PROPERTIES, type PaneBlockKey, type PanelProperty, type PanelPropertyKey } from "@/lib/request-layout";
import { customProperty, isCustomProperty } from "@/lib/custom-property";
import { formatCustomValue, parseValues, type CustomFieldDef } from "@/lib/requests/custom-fields";

const PROPERTY_LABEL = Object.fromEntries(PANEL_PROPERTIES) as Record<PanelPropertyKey, string>;
import { ActionForm, ConfirmActionButton, ConfirmButton, FieldError, OverwriteBox, SubmitButton } from "@/components/action-form";
import { SEEN_FIELD } from "@/lib/edit-collisions";
import { AssocRow, assocPopover, CountBox, PropertiesPanel, PropRow, PropSection } from "@/components/screens";
import { CopyButton, RevealOnChange } from "@/components/screens-client";
import { Card, Field, Input, Select, cx } from "@/components/ui";
import type { RequestOptions } from "@/lib/requests/options";
import { isOverdueNow } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import type { SettingValue } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { link, linkContractAction, linkReleaseAction, quickUpdate, removeRequestFileAction, startMyTimer, stopMyTimer, unlink, unlinkContractAction, unlinkReleaseAction } from "./actions";
import { WorklogTimerMenu, type RunningTimer } from "./worklog-timer-menu";
import { RequesterRequestsDialog } from "./requester-requests-dialog";
import { LazyDetails } from "@/components/lazy-details";
import type { RequestAssociations, RequestDetail } from "./detail-data";
import { AcknowledgeBox } from "@/components/acknowledge-box";
import { FcrBox, StatusSchedulerFields, suggestedFcr } from "@/components/status-scheduler-fields";

/** "Delay by 14Hrs 26Mins" since a due date passed, as the reference words it. */
function delay(due: Date, now: Date) {
  const mins = Math.max(1, Math.round((now.getTime() - due.getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `Delay by ${h ? `${h}Hrs ` : ""}${m}Mins`;
}

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

/** The text of every <option> among a select's children (through arrays and fragments). */
function optionTexts(children: ReactNode): string[] {
  return Children.toArray(children).flatMap((c) => {
    if (!isValidElement<{ children?: ReactNode }>(c)) return [];
    if (c.type === "option") return [Children.toArray(c.props.children).filter((t) => typeof t === "string" || typeof t === "number").join("")];
    return optionTexts(c.props.children);
  });
}

/** A select that reads as the bold value it holds; the chevron shows only on hover or focus. */
function InlineSelect({ marker, children, ...props }: ComponentProps<"select"> & { marker?: ReactNode }) {
  const texts = optionTexts(children);
  return (
    <div className="group relative inline-flex max-w-full items-center gap-1.5">
      {marker}
      {/* Chromium sizes a select from its options before the desk's font has loaded and never again,
          so "Service Desk" lost its last letter. An invisible copy of the options, one a line and
          laid out in the real font, sets the width instead; the select fills it. */}
      <span className="-ml-1.5 inline-grid min-w-0 max-w-full">
        {/* pr-8, not the select's pr-6: Chromium keeps a few pixels of the select's own box for its arrow. */}
        <span aria-hidden className="invisible col-start-1 row-start-1 h-0 overflow-hidden whitespace-pre border border-transparent pl-1.5 pr-8 text-[0.8125rem] font-medium">
          {texts.map((t, i) => (
            <Fragment key={i}>
              {i ? <br /> : null}
              {t}
            </Fragment>
          ))}
        </span>
        <select
          {...props}
          className="col-start-1 row-start-1 w-full min-w-0 cursor-pointer appearance-none truncate rounded-md border border-transparent bg-transparent py-1 pl-1.5 pr-6 text-[0.8125rem] font-medium text-sd-title hover:bg-white hover:border-sd-border focus:outline-none focus-visible:border-indigo-500"
        >
          {children}
        </select>
      </span>
      <ChevronDown className="pointer-events-none absolute right-0.5 h-3.5 w-3.5 text-slate-500 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" aria-hidden />
    </div>
  );
}

const square = (color: string | null | undefined, className = "bg-slate-300") =>
  color ? (
    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
  ) : (
    <span aria-hidden className={cx("h-2 w-2 shrink-0 rounded-full", className)} />
  );

const dot = (online: boolean) => <span aria-hidden title={online ? "Online" : "Offline"} className={cx("h-[7px] w-[7px] shrink-0 rounded-full", online ? "bg-sd-ok" : "bg-slate-300")} />;

/**
 * The link popover of an association row. It opens beside the properties card, over the
 * record, so an open one never covers the next row's "Attach" (on phones it drops below).
 */
function AssocPopover({ name, label, children }: { name: string; /** What it attaches, for the accessible name: "Attach a release". */ label: string; children: ReactNode }) {
  return (
    <details data-assoc={name} className="relative">
      <summary aria-label={`Attach ${label}`} className="cursor-pointer list-none text-indigo-600 hover:underline [&::-webkit-details-marker]:hidden">
        Attach
      </summary>
      <div className={cx(assocPopover, "lg:right-full lg:top-0 lg:mt-0 lg:mr-3")}>{children}</div>
    </details>
  );
}

/** The record's right column: the properties card (with its associations) and the requester's other requests. */
export function SidePanel({
  request,
  options,
  canEdit,
  settings,
  previous,
  summary,
  prefixes,
  canCreateRelease,
  associations,
  technicianOnline,
  askAcknowledgement = false,
  order = DEFAULT_REQUEST_LAYOUT.pane,
  properties = DEFAULT_REQUEST_LAYOUT.properties,
  customDefs = [],
  timer = { text: "No one is working on this request", timers: [] },
  ownedAssets = null,
  seen = null,
}: {
  /** Phase 303: when the page was drawn (the request's latest change), for the panel's Update check. */
  seen?: Date | null;
  /** Phase 236: the requester's assets this person may see; null when they may see no assets. */
  ownedAssets?: { id: string; name: string }[] | null;
  /** Phase 230: who is working on the request (worded for the viewer) and the running timers. */
  timer?: { text: string; timers: RunningTimer[] };
  /** The properties in the panel, in order (request details page layout). */
  properties?: PanelProperty[];
  /** The active additional fields, for those the layout shows as properties. */
  customDefs?: CustomFieldDef[];
  /** The side panel's order (request details page layout). */
  order?: PaneBlockKey[];
  /** Closure rule: ask whether the requester accepted the fix when completing. */
  askAcknowledgement?: boolean;
  /** Record prefixes for releases and contracts, as set in Setup. */
  prefixes: { release: string; contract: string; purchase?: string };
  /** The person may create releases: the Releases row offers New, a release started by this request. */
  canCreateRelease?: boolean;
  associations: RequestAssociations;
  previous: { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; createdAt: Date; status: { name: string } }[];
  /** "done/total" for tasks and checklists, and how many reminders. */
  summary: { tasks: string; checklists: string; reminders: number };
  request: RequestDetail;
  options: RequestOptions;
  canEdit: boolean;
  settings: SettingValue<"requests">;
  /** The assigned technician is signed in now. */
  technicianOnline: boolean;
}) {
  const tz = request.site?.timeZone;
  const now = new Date();
  const ref = formatRef(request, settings);
  const technicians = request.groupId
    ? options.technician.filter((t) => t.groups.includes(request.groupId!) || t.value === request.technicianId)
    : options.technician;
  const parent = request.parentLink?.to ?? null;
  const children = request.childLinks.map((l) => ({ ...l.from, comment: l.comment }));
  const statusColour = request.status.color ?? "#64748b";
  const statusFlag = <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: statusColour, boxShadow: `0 0 0 3px color-mix(in oklab, ${statusColour} 20%, transparent)` }} />;
  const site = request.site?.name;

  const associationsSection = (
    <PropSection title="Associations">
      <AssocRow
        label="Linked requests"
        actions={
          // A child has one parent and no children of its own: it can only be detached.
          canEdit && !parent ? (
            <AssocPopover name="link" label="linked requests">
              <ActionForm action={link.bind(null, request.id)} submitLabel="Link requests" className="space-y-2">
                <Field label="Request numbers" name="number" id="assoc-number" hint="Comma separated; they become this request's children.">
                  <Input id="assoc-number" name="number" placeholder="e.g. 42, 43" />
                  <FieldError name="number" />
                </Field>
                <Field label="Comment (optional)" name="comment" id="assoc-comment">
                  <Input id="assoc-comment" name="comment" maxLength={1000} />
                </Field>
              </ActionForm>
            </AssocPopover>
          ) : null
        }
      >
        {parent ? (
          // A div, not a p: the Detach button is a form, which a paragraph may not hold.
          <div className="flex items-start justify-between gap-2">
            <span>
              Linked to{" "}
              <Link href={`/requests/${parent.number}`} className="text-indigo-700 hover:underline">
                {formatRef(parent, settings)}
              </Link>{" "}
              {parent.subject} <span className="text-xs text-slate-400">({parent.status.name})</span>
            </span>
            {canEdit ? <ConfirmButton action={unlink.bind(null, request.id, parent.id)} label="Detach" variant="ghost" ariaLabel={`Detach from ${formatRef(parent, settings)}`} className="h-6! px-1.5!" /> : null}
          </div>
        ) : children.length === 0 ? (
          <p className="text-sd-muted">None.</p>
        ) : (
          <>
            <p className="text-xs text-sd-muted">{children.length === 1 ? "1 request linked" : `${children.length} requests linked`}</p>
            <ul className="space-y-1" aria-label="Linked requests">
              {children.map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-2">
                  <span>
                    <Link href={`/requests/${l.number}`} className="text-indigo-700 hover:underline">
                      {formatRef(l, settings)}
                    </Link>{" "}
                    {l.subject} <span className="text-xs text-slate-400">({l.status.name})</span>
                    {l.comment ? <span className="block text-xs text-slate-500">{l.comment}</span> : null}
                  </span>
                  {canEdit ? <ConfirmButton action={unlink.bind(null, request.id, l.id)} label="✕" variant="ghost" ariaLabel={`Detach request ${formatRef(l, settings)}`} className="h-6! px-1.5!" /> : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </AssocRow>
      {associations.releases ? (
        <AssocRow
          label="Releases"
          actions={
            canEdit ? (
              <AssocPopover name="releases" label="a release">
                <ActionForm action={linkReleaseAction.bind(null, request.id)} submitLabel="Add release" className="space-y-2">
                  <Field label="Release number" name="release" id="assoc-release">
                    <Input id="assoc-release" name="release" placeholder={`e.g. ${prefixes.release}4`} />
                    <FieldError name="release" />
                  </Field>
                  <Field label="Relation" name="kind" id="assoc-release-kind">
                    <Select
                      id="assoc-release-kind"
                      name="kind"
                      options={[
                        { value: "INITIATED", label: "This request started the release" },
                        { value: "CAUSED", label: "The release caused this request" },
                      ]}
                      defaultValue="INITIATED"
                    />
                  </Field>
                </ActionForm>
              </AssocPopover>
            ) : null
          }
        >
          {canCreateRelease ? (
            <Link href={`/releases/new?fromRequest=${request.number}`} className="text-sm text-indigo-700 hover:underline">
              New release started by this request
            </Link>
          ) : null}
          {associations.releases.length === 0 ? <p className="text-sd-muted">None.</p> : null}
          <ul className="space-y-1" aria-label="Associated releases">
            {associations.releases.map((l) => (
              <li key={l.releaseId} className="flex items-start justify-between gap-2">
                <span>
                  <Link href={`/releases/${l.release.number}`} className="text-indigo-700 hover:underline">
                    {prefixes.release}
                    {l.release.number}
                  </Link>{" "}
                  {l.release.title}{" "}
                  <span className="text-xs text-slate-400">
                    ({l.release.status.name} · {l.kind === "CAUSED" ? "caused this request" : "started by this request"})
                  </span>
                </span>
                {canEdit ? <ConfirmButton action={unlinkReleaseAction.bind(null, request.id, l.releaseId)} label="✕" variant="ghost" ariaLabel={`Unlink release ${prefixes.release}${l.release.number}`} className="h-6! px-1.5!" /> : null}
              </li>
            ))}
          </ul>
        </AssocRow>
      ) : null}
      {associations.contracts ? (
        <AssocRow
          label="Contracts"
          actions={
            canEdit ? (
              <AssocPopover name="contracts" label="a contract">
                <ActionForm action={linkContractAction.bind(null, request.id)} submitLabel="Add contract" className="space-y-2">
                  <Field label="Contract number" name="contract" id="assoc-contract">
                    <Input id="assoc-contract" name="contract" placeholder={`e.g. ${prefixes.contract}3`} />
                    <FieldError name="contract" />
                  </Field>
                </ActionForm>
              </AssocPopover>
            ) : null
          }
        >
          {associations.contracts.length === 0 ? <p className="text-sd-muted">None.</p> : null}
          <ul className="space-y-1" aria-label="Contracts invoked">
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
                {canEdit ? <ConfirmButton action={unlinkContractAction.bind(null, request.id, l.contractId)} label="✕" variant="ghost" ariaLabel={`Unlink contract ${prefixes.contract}${l.contract.number}`} className="h-6! px-1.5!" /> : null}
              </li>
            ))}
          </ul>
        </AssocRow>
      ) : null}
      {associations.purchases?.length ? (
        <AssocRow label="Purchase orders">
          <ul className="space-y-1" aria-label="Purchase orders">
            {associations.purchases.map((p) => (
              <li key={p.id}>
                <Link href={`/purchases/${p.id}`} className="text-indigo-700 hover:underline">
                  {prefixes.purchase ?? ""}
                  {p.number}
                </Link>{" "}
                {p.title}
              </li>
            ))}
          </ul>
        </AssocRow>
      ) : null}
    </PropSection>
  );

  // With spot edit off (Request settings) the panel only shows values; Edit changes them.
  const spot = canEdit && settings.spotEdit;
  /** One property's row, in place; null where it does not apply. */
  const propertyRow = (k: PanelPropertyKey): ReactNode => {
    switch (k) {
      case "requestId":
        return (
          <PropRow label="Request ID">
            <div className="flex items-center gap-1">
              {ref}
              <CopyButton text={ref} label="Copy request ID" />
            </div>
          </PropRow>
        );
      case "status":
        return spot ? (
          <PropRow label="Status">
            <InlineSelect name="statusId" aria-label="Status" defaultValue={request.statusId} marker={statusFlag}>
              {options.status.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </InlineSelect>
            <FieldError name="statusId" />
          </PropRow>
        ) : (
          <PropRow label="Status">
            <div className="flex items-center gap-1.5">
              {statusFlag}
              {request.status.name}
            </div>
          </PropRow>
        );
      case "lifeCycle":
        return <PropRow label="Life cycle">{request.template?.lifeCycle?.name ?? "Not assigned"}</PropRow>;
      case "priority":
        return spot ? (
          <PropRow label="Priority">
            <InlineSelect name="priorityId" aria-label="Priority" defaultValue={request.priorityId ?? ""} marker={request.priority ? square(request.priority.color) : null}>
              <option value="">— None —</option>
              {options.priority.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </InlineSelect>
          </PropRow>
        ) : (
          <PropRow label="Priority">
            {request.priority ? (
              <div className="flex items-center gap-1.5">
                {square(request.priority.color)}
                {request.priority.name}
              </div>
            ) : null}
          </PropRow>
        );
      case "technician":
        return spot ? (
          <PropRow label="Technician">
            <InlineSelect name="technicianId" aria-label="Technician" defaultValue={request.technicianId ?? ""} marker={request.technicianId ? dot(technicianOnline) : null}>
              <option value="">— Unassigned —</option>
              {technicians.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </InlineSelect>
          </PropRow>
        ) : (
          <PropRow label="Technician">
            {request.technician ? (
              <div className="flex items-center gap-1.5">
                {dot(technicianOnline)}
                {request.technician.name}
              </div>
            ) : (
              "Unassigned"
            )}
          </PropRow>
        );
      case "groupSite":
        return spot ? (
          <PropRow label="Group & Site">
            <div className="flex flex-wrap items-center">
              <InlineSelect name="groupId" aria-label="Group" defaultValue={request.groupId ?? ""}>
                <option value="">— None —</option>
                {options.group.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </InlineSelect>
              {/* Phase 509: no comma after "None". */}
              {site ? <span className="whitespace-pre">{request.groupId ? " , " : " "}{site}</span> : null}
            </div>
          </PropRow>
        ) : (
          <PropRow label="Group & Site">{[request.group?.name, site].filter(Boolean).join(" , ") || null}</PropRow>
        );
      case "tasks":
        return (
          <PropRow label="Tasks">
            <CountBox>{summary.tasks}</CountBox>
          </PropRow>
        );
      case "checklists":
        return (
          <PropRow label="Checklists">
            <CountBox>{summary.checklists}</CountBox>
          </PropRow>
        );
      case "reminders":
        return (
          <PropRow label="Reminders">
            <CountBox>{summary.reminders}</CountBox>
          </PropRow>
        );
      case "approvalStatus":
        return (
          <PropRow label="Approval status">
            <div className="flex items-center gap-1.5">
              {square(null)}
              {request.approvalStatus === "NOT_CONFIGURED" ? "Not configured" : request.approvalStatus.toLowerCase().replace(/^./, (c) => c.toUpperCase())}
            </div>
          </PropRow>
        );
      case "attachments":
        return (
          <PropRow label="Attachments">
            <div className="flex items-center gap-1">
              <CountBox>{request.attachments.length}</CountBox>
              <details className="relative">
                <summary title="Attachments" aria-label="Show attachments" className="inline-flex h-5 cursor-pointer list-none items-center gap-0.5 rounded px-1 text-slate-500 hover:bg-slate-100">
                  <Paperclip className="h-3.5 w-3.5" aria-hidden />
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <div className={assocPopover}>
                  {request.attachments.length ? (
                    <ul className="space-y-1 text-[0.8667rem] font-normal">
                      {request.attachments.map((a) => (
                        <li key={a.id}>
                          <a href={`/attachments/${a.id}`} className="text-indigo-700 hover:underline">
                            {a.fileName}
                          </a>{" "}
                          <span className="text-xs text-slate-400">
                            {a.slot === "rca" ? "RCA report, " : ""}
                            {formatSize(a.size)}
                          </span>
                          {/* Phase 316: a request's own files can be removed, as a problem's can (Phase 179).
                              Formless: with spot edit on, these rows sit inside the properties form. */}
                          {canEdit ? (
                            <ConfirmActionButton
                              action={removeRequestFileAction.bind(null, a.id)}
                              label="Remove"
                              ariaLabel={`Remove ${a.fileName}`}
                              confirm="Do you want to delete the attachment?"
                              className="ml-1 h-6! px-1.5!"
                            />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[0.8667rem] font-normal text-sd-muted">No files.</p>
                  )}
                </div>
              </details>
            </div>
          </PropRow>
        );
      case "dueBy":
        return (
          <PropRow label="Due by">
            {request.resolutionDueAt ? (
              isOverdueNow(request, now) ? (
                <span className="text-red-700">{delay(request.resolutionDueAt, now)}</span>
              ) : (
                formatDateTime(request.resolutionDueAt, tz)
              )
            ) : null}
          </PropRow>
        );
      case "worklogTimer":
        // Phase 230: who is working on the request, and the person's own timer.
        return (
          <PropRow label="Worklog timer">
            <WorklogTimerMenu
              text={timer.text}
              timers={timer.timers}
              canEdit={canEdit}
              start={startMyTimer.bind(null, request.id)}
              stop={stopMyTimer.bind(null, request.id)}
              addHref={`/requests/${request.number}?tab=worklogs#log-time`}
            />
          </PropRow>
        );
      case "sla":
        // The service level, under the properties as on the reference.
        return <PropRow label="SLA">{request.sla?.name ?? "None"}</PropRow>;
      case "responseDue":
        return (
          <PropRow label="Response due">
            {request.firstRespondedAt ? (
              <span className="text-green-700">Responded {formatDateTime(request.firstRespondedAt, tz)}</span>
            ) : request.responseDueAt ? (
              <span className={request.isResponseOverdue || request.responseDueAt < now ? "text-red-700" : ""}>{formatDateTime(request.responseDueAt, tz)}</span>
            ) : null}
          </PropRow>
        );
      case "resolutionDue":
        return (
          <PropRow label="Resolution due">
            {request.resolutionDueAt ? <span className={isOverdueNow(request, now) ? "text-red-700" : ""}>{formatDateTime(request.resolutionDueAt, tz)}</span> : null}
          </PropRow>
        );
      case "pausedSince":
        return request.slaPausedAt && request.status.statusType !== "COMPLETED" ? <PropRow label="Paused since">{formatDateTime(request.slaPausedAt, tz)}</PropRow> : null;
      case "resolvedAt":
        return request.resolvedAt ? <PropRow label="Resolved">{formatDateTime(request.resolvedAt, tz)}</PropRow> : null;
      case "closedAt":
        return request.closedAt ? <PropRow label="Closed">{formatDateTime(request.closedAt, tz)}</PropRow> : null;
      case "createdAt":
        return <PropRow label="Created on">{formatDateTime(request.createdAt, tz)}</PropRow>;
      default:
        return <PropRow label={PROPERTY_LABEL[k]}>{request[k]?.name}</PropRow>;
    }
  };
  const values = parseValues(request.customFields);
  /** An additional field's row; none once the field is gone or inactive. */
  const customRow = (k: string): ReactNode => {
    const def = customDefs.find((d) => customProperty(d.key) === k);
    return def ? <PropRow label={def.label}>{formatCustomValue(def, values[def.key]) || null}</PropRow> : null;
  };
  const rows = properties.map((k) => <Fragment key={k}>{isCustomProperty(k) ? customRow(k) : propertyRow(k)}</Fragment>);
  const propertyRows = spot ? (
    <ActionForm action={quickUpdate.bind(null, request.id)} hideSubmit className="space-y-0">
      <input type="hidden" name="spotEdit" value="1" />
      {/* Phase 303: Update asks before replacing a property someone changed after this page was drawn. */}
      {seen ? <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} /> : null}
      {/* The selects read as values; Update (and the reason) appear once one is changed. Phase 271: a
          select keeps the value it was first drawn with, so after a change made on this page (Pick up,
          Assign) the fields start again from the request's new values. Keyed inside the form, so its
          own message stays. Phase 272: Update sends only the properties changed here, so a page
          someone else changed meanwhile does not put their old values back. */}
      <RevealOnChange key={request.updatedAt.getTime()} track>
        {rows}
        <FieldError name="resolution" />
        <div data-reveal>
          <AcknowledgeBox show={askAcknowledgement} id="panel-ack" />
        </div>
        {request.status.statusType !== "COMPLETED" ? (
          <div data-reveal className="py-1">
            <FcrBox suggested={suggestedFcr(request)} id="panel-fcr" hint="Counts when the new status closes the request." />
          </div>
        ) : null}
        <div data-reveal className="py-1">
          <StatusSchedulerFields statuses={options.status} idPrefix="panel-schedule" />
        </div>
        {/* The reason the request settings ask for, or (Phase 269) the reference's free Comments. */}
        <div data-reveal className="py-2">
          <label htmlFor="panel-reason" className="block text-[0.8rem] text-sd-muted">
            {settings.statusChangeReason !== "NONE" ? `Reason for a status change${settings.statusReasonRequired ? " *" : ""}` : "Comments"}
          </label>
          <input id="panel-reason" name="reason" maxLength={500} className="mt-1 h-[1.8667rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem]" />
          <FieldError name="reason" />
        </div>
        <div className="py-1 empty:hidden">
          <OverwriteBox href={`/requests/${request.number}`} />
        </div>
        {/* Phase 508: in sight at the screen's foot however long the list of properties is. */}
        <span data-reveal className="sticky bottom-0 z-10 block border-t border-sd-border bg-white py-2">
          <SubmitButton label="Update" />
        </span>
      </RevealOnChange>
    </ActionForm>
  ) : (
    <>{rows}</>
  );
  // Phase 236: the reference's Requester Details: who it is, the full details on demand, the assets
  // they own, and all their requests in a dialog; then the latest few, as before.
  const requester = request.requester;
  const fullDetails: [string, string | null | undefined][] = [
    ["Customer", request.customer?.name],
    ["Employee ID", requester.employeeId],
    ["Phone", requester.phone],
    ["Mobile", requester.mobile],
    ["Job title", requester.jobTitle],
    ["Site", requester.site?.name],
    // Phase 480: only when known, so a desk without them keeps its short list.
    ...(requester.officeLocation ? [["Office", requester.officeLocation] as [string, string]] : []),
    ...(requester.city ? [["City", requester.city] as [string, string]] : []),
    ...(requester.company ? [["Company", requester.company] as [string, string]] : []),
    ["Department", requester.department?.name],
    ["Reporting manager", requester.reportingTo?.name],
  ];
  const linkText = "text-[0.8667rem] text-indigo-700 hover:underline";
  const previousCard = (
      <Card className="p-4 shadow-none" data-requester-details>
        <h2 className="mb-1 text-sm font-semibold">Requester details</h2>
        <p className="text-[0.8667rem] font-medium text-sd-title">{requester.name}</p>
        {/* Phase 421: the customer company the request is for, seen without opening anything. */}
        {request.customer ? (
          <p className="text-[0.8125rem] text-sd-text">
            {request.customer.name}
          </p>
        ) : null}
        <a href={`mailto:${requester.email}`} className="break-all text-[0.8125rem] text-indigo-700 hover:underline">
          {requester.email}
        </a>
        <div className="mt-2 flex flex-col items-start gap-1">
          <LazyDetails name="requester-full" summary="View full details" openSummary="Hide full details" summaryClassName={linkText} className="w-full">
            <dl className="my-1 grid grid-cols-[7.5rem_1fr] gap-x-2 gap-y-1 text-[0.8125rem]">
              {fullDetails.map(([label, value]) => (
                <Fragment key={label}>
                  <dt className="text-sd-muted">{label}</dt>
                  <dd>{value || "—"}</dd>
                </Fragment>
              ))}
            </dl>
          </LazyDetails>
          {ownedAssets?.length ? (
            <LazyDetails name="requester-assets" summary={`Assets owned (${ownedAssets.length})`} summaryClassName={linkText} className="w-full">
              <ul className="my-1 space-y-0.5 text-[0.8125rem]" aria-label="Assets owned">
                {ownedAssets.map((a) => (
                  <li key={a.id}>
                    <Link href={`/assets/${a.id}`} className="text-indigo-700 hover:underline">
                      {a.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </LazyDetails>
          ) : null}
          <RequesterRequestsDialog number={request.number} requester={requester.name} />
        </div>
        <h3 className="mb-1 mt-3 text-sm font-semibold">Previous requests from {request.requester.name}</h3>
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
  );

  // In the layout's order; Associations directly after Properties stays in the same card.
  const blocks: ReactNode[] = [];
  for (let i = 0; i < order.length; i++) {
    const b = order[i];
    if (b === "properties") {
      const joined = order[i + 1] === "associations";
      blocks.push(
        <PropertiesPanel key="properties" sections={joined ? associationsSection : undefined}>
          {propertyRows}
        </PropertiesPanel>,
      );
      if (joined) i++;
    } else if (b === "associations") {
      blocks.push(
        <div key="associations" className="border-t border-sd-border pt-1 [&>details]:border-t-0">
          {associationsSection}
        </div>,
      );
    } else blocks.push(<Fragment key="previous">{previousCard}</Fragment>);
  }
  return <>{blocks}</>;
}
