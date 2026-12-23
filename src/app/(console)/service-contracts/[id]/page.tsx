import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CheckList } from "@/components/check-list";
import { Badge, Button, Card, Checkbox, Field, Input, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { choiceLabel } from "@/lib/kept-choices";
import { moneyFormatter } from "@/lib/money";
import { serviceContractWhereFor } from "@/lib/service-contracts/service";
import {
  DAY_MS,
  SERVICE_BILLING,
  SERVICE_CONTRACT_KINDS,
  SERVICE_CONTRACT_STATE_LABEL,
  VISIT_STATE_LABEL,
  isoDay,
  serviceContractRef,
  serviceContractState,
  visitState,
} from "@/lib/service-contracts/terms";
import {
  cancelServiceContractAction,
  deleteServiceContractAction,
  markVisitDoneAction,
  reinstateServiceContractAction,
  removeVisitAction,
  renewServiceContractAction,
  reopenVisitAction,
  saveServiceContractAction,
  saveVisitAction,
} from "../actions";

const BACK = { href: "/service-contracts", label: "Service contracts" };
const summary = "cursor-pointer text-[0.8125rem] font-medium text-indigo-700 hover:underline";
/** The same day a year on (the last day of a one-year term that starts the day after `from`). */
const yearOn = (from: Date) => new Date(Date.UTC(from.getUTCFullYear() + 1, from.getUTCMonth(), from.getUTCDate()));

/** Phase 423: one service contract: its terms, the sites and SLAs it names, its visits and its requests. */
export default async function ServiceContractPage({ params, searchParams }: PageProps<"/service-contracts/[id]">) {
  const user = await requireUser();
  const scope = serviceContractWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const { id } = await params;
  const sp = await searchParams;
  const isNew = id === "new";
  if (isNew && !can(user, "contracts", "create")) redirect("/forbidden");
  const contract = isNew
    ? null
    : await db.serviceContract.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          sites: { select: { siteId: true } },
          slas: { select: { slaId: true } },
          renewedFrom: { select: { id: true, number: true } },
          renewedBy: { select: { id: true, number: true } },
          visits: { orderBy: [{ plannedFor: "asc" }, { createdAt: "asc" }], include: { site: { select: { name: true } }, doneBy: { select: { name: true } }, request: { select: { number: true } } } },
          _count: { select: { requests: { where: { isDeleted: false } } } },
        },
      });
  if (!isNew && !contract) notFound();

  const customerId = contract?.customerId ?? (typeof sp.customer === "string" ? sp.customer : "");
  const customer = customerId
    ? await db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, sites: { orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } } } })
    : null;

  // A new contract starts with its customer: the sites to tick are that customer's.
  if (!customer) {
    const customers = await db.customer.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    return (
      <div>
        <PageHeader back={BACK} title="New service contract" description="First choose the customer the contract is with." />
        {customers.length ? (
          <form action="/service-contracts/new" className="flex max-w-xl flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1">
              <label htmlFor="customer" className="mb-1 block text-[0.8125rem] font-semibold text-sd-text">
                Customer
              </label>
              <Select name="customer" options={customers.map((c) => ({ value: c.id, label: c.name }))} placeholder="— Choose —" defaultValue="" required />
            </div>
            <Button type="submit">Continue</Button>
          </form>
        ) : (
          <p className="max-w-2xl rounded-md border border-sd-border bg-white p-4 text-sm text-sd-text">
            There are no customers yet. A service contract is with a customer, so add the customer first under Setup, Customers.
          </p>
        )}
      </div>
    );
  }

  const now = new Date();
  const editScope = serviceContractWhereFor(user, "edit");
  const deleteScope = serviceContractWhereFor(user, "delete");
  const [canEdit, canDelete, technicians, slas, money, requests, openRequests] = await Promise.all([
    isNew ? true : editScope ? db.serviceContract.count({ where: { AND: [editScope, { id }] } }).then(Boolean) : false,
    !isNew && deleteScope ? db.serviceContract.count({ where: { AND: [deleteScope, { id }] } }).then(Boolean) : false,
    db.user.findMany({ where: { userType: "TECHNICIAN", OR: [{ isActive: true }, ...(contract?.ownerId ? [{ id: contract.ownerId }] : [])] }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    db.sla.findMany({
      where: { OR: [{ isActive: true }, ...(contract ? [{ id: { in: contract.slas.map((s) => s.slaId) } }] : [])] },
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, kind: true, isActive: true },
    }),
    moneyFormatter(),
    contract ? db.request.findMany({ where: { serviceContractId: contract.id, isDeleted: false }, orderBy: { createdAt: "desc" }, take: 8, select: { number: true, subject: true, createdAt: true, status: { select: { name: true } } } }) : [],
    contract ? db.request.count({ where: { serviceContractId: contract.id, isDeleted: false, status: { statusType: { not: "COMPLETED" } } } }) : 0,
  ]);
  const state = contract ? serviceContractState(contract, now) : null;
  const covered = contract && !contract.allSites ? customer.sites.filter((s) => contract.sites.some((x) => x.siteId === s.id)) : customer.sites;
  const siteOptions = covered.map((s) => ({ value: s.id, label: choiceLabel(s.name, s.isActive) }));
  const start = contract?.startDate ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = contract?.endDate ?? new Date(yearOn(start).getTime() - DAY_MS);
  const visits = contract?.visits.map((v) => ({ ...v, state: visitState(v, now) })) ?? [];
  const count = (s: string) => visits.filter((v) => v.state === s).length;

  return (
    <div>
      <PageHeader
        back={BACK}
        title={contract ? `${serviceContractRef(contract.number)} ${contract.name}` : `New service contract with ${customer.name}`}
        actions={state ? <Badge color={SERVICE_CONTRACT_STATE_LABEL[state].color}>{SERVICE_CONTRACT_STATE_LABEL[state].label}</Badge> : null}
      />
      {contract?.canceledAt ? (
        <p role="status" className="mb-4 max-w-3xl rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[0.8125rem] text-red-800">
          Cancelled on {dayText(contract.canceledAt)}
          {contract.cancelReason ? `: ${contract.cancelReason}` : "."} Requests made since then do not fall under it.
        </p>
      ) : null}

      <fieldset disabled={!canEdit} className="min-w-0">
        <ActionForm action={saveServiceContractAction.bind(null, isNew ? null : id)} submitLabel={isNew ? "Add contract" : "Save"} hideSubmit={!canEdit}>
          <input type="hidden" name="customerId" value={customer.id} />
          <Field label="Customer" name="customerName" hint={isNew ? undefined : "A contract stays with its customer."}>
            <Input name="customerName" value={customer.name} readOnly />
            <FieldError name="customerId" />
          </Field>
          <Field label="Name" name="name" hint="What you call it, such as AMC 2027-28, head office.">
            <Input name="name" defaultValue={contract?.name} required maxLength={200} />
            <FieldError name="name" />
          </Field>
          <Field label="Kind" name="kind">
            <Select name="kind" options={Object.entries(SERVICE_CONTRACT_KINDS).map(([value, label]) => ({ value, label }))} defaultValue={contract?.kind ?? "AMC"} />
            <FieldError name="kind" />
          </Field>
          <Field label="Customer's reference" name="customerRef" hint="Optional. Their order or agreement number.">
            <Input name="customerRef" defaultValue={contract?.customerRef ?? undefined} maxLength={100} />
            <FieldError name="customerRef" />
          </Field>
          <Field label="Starts" name="startDate">
            <Input name="startDate" type="date" defaultValue={isoDay(start)} required />
            <FieldError name="startDate" />
          </Field>
          <Field label="Ends" name="endDate" hint="Its last day.">
            <Input name="endDate" type="date" defaultValue={isoDay(end)} required />
            <FieldError name="endDate" />
          </Field>
          <Field label="Value" name="value" hint="Optional. The amount for the whole term.">
            <Input name="value" inputMode="decimal" defaultValue={contract?.value?.toString()} />
            <FieldError name="value" />
          </Field>
          <Field label="Billed" name="billing">
            <Select name="billing" options={Object.entries(SERVICE_BILLING).map(([value, label]) => ({ value, label }))} placeholder="— Not set —" defaultValue={contract?.billing ?? ""} />
            <FieldError name="billing" />
          </Field>
          <Field label="Visits a year" name="visitsPerYear" hint="Preventive visits promised each year; 0 for none. They are planned evenly over the term. Changing this or the dates plans the visits not yet done again.">
            <Input name="visitsPerYear" type="number" min={0} max={52} defaultValue={contract?.visitsPerYear ?? 0} required />
            <FieldError name="visitsPerYear" />
          </Field>
          <Field label="Covers" name="allSites" id="contract-all-sites">
            <Checkbox id="contract-all-sites" name="allSites" label={`Every site of ${customer.name}`} defaultChecked={contract?.allSites ?? true} />
          </Field>
          <Field label="Only these sites" name="siteIds" id="contract-sites" hint="Used when the box above is not ticked.">
            <CheckList
              id="contract-sites"
              name="siteIds"
              label="Only these sites"
              options={customer.sites.map((s) => ({ value: s.id, label: choiceLabel(s.name, s.isActive) }))}
              defaultValue={contract?.sites.map((s) => s.siteId) ?? []}
              empty="This customer has no sites yet."
            />
            <FieldError name="siteIds" />
          </Field>
          <Field
            label="SLAs"
            name="slaIds"
            id="contract-slas"
            hint="The response and resolution times promised. A request under this contract gets the first of these whose conditions match (so one per priority works). An SLA ticked on any service contract is kept for requests under those contracts. None ticked: SLAs match as for any other request."
          >
            <CheckList
              id="contract-slas"
              name="slaIds"
              label="SLAs"
              options={slas.map((s) => ({ value: s.id, label: choiceLabel(`${s.name} (${s.kind === "INCIDENT" ? "incidents" : "service requests"})`, s.isActive) }))}
              defaultValue={contract?.slas.map((s) => s.slaId) ?? []}
              empty="No SLAs yet. They are made under Setup."
            />
            <FieldError name="slaIds" />
          </Field>
          <Field label="Owner" name="ownerId" hint="The technician who looks after it and hears when it is about to end. Left empty on a new contract: the customer's account manager.">
            <Select name="ownerId" options={technicians.map((t) => ({ value: t.id, label: choiceLabel(t.name, t.isActive) }))} placeholder="— None —" defaultValue={contract?.ownerId ?? ""} />
            <FieldError name="ownerId" />
          </Field>
          <Field label="Remind before it ends" name="notifyDaysBefore" hint="Days. From then on it shows as Ending soon, and its owner is told once.">
            <Input name="notifyDaysBefore" type="number" min={0} max={365} defaultValue={contract?.notifyDaysBefore ?? 60} required />
            <FieldError name="notifyDaysBefore" />
          </Field>
          <Field label="Scope and notes" name="description" hint="What is covered and what is not, in your own words.">
            <Textarea name="description" rows={4} defaultValue={contract?.description ?? undefined} />
            <FieldError name="description" />
          </Field>
        </ActionForm>
      </fieldset>

      {contract ? (
        <>
          <Card className="mt-6 p-5" data-contract-visits>
            <h2 id="visits" className="text-base font-semibold text-sd-title">
              Visits
            </h2>
            <p className="mt-1 text-sm text-sd-text">
              {visits.length
                ? `${count("DONE")} of ${visits.length} done${count("MISSED") ? `, ${count("MISSED")} missed` : ""}${count("DUE") ? `, ${count("DUE")} due this week` : ""}.`
                : "No visits are planned. Set Visits a year above, or plan one below."}
            </p>
            {visits.length ? (
              <div className="mt-3">
                <Table flush head={["Planned for", "Site", "Status", "Done", "Request", "Note", ""]}>
                  {visits.map((v) => (
                    <tr key={v.id} data-visit={isoDay(v.plannedFor)}>
                      <Td>
                        <span className="whitespace-nowrap">{dayText(v.plannedFor)}</span>
                      </Td>
                      <Td>{v.site?.name ?? "—"}</Td>
                      <Td>
                        <Badge color={VISIT_STATE_LABEL[v.state].color}>{VISIT_STATE_LABEL[v.state].label}</Badge>
                      </Td>
                      <Td>{v.doneOn ? `${dayText(v.doneOn)}${v.doneBy ? `, ${v.doneBy.name}` : ""}` : "—"}</Td>
                      <Td>
                        {v.request ? (
                          <Link href={`/requests/${v.request.number}`} className="text-indigo-700 hover:underline">
                            #{v.request.number}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </Td>
                      <Td>
                        <span className="block max-w-xs whitespace-pre-wrap">{v.note ?? "—"}</span>
                      </Td>
                      <Td>
                        {!canEdit ? null : v.doneOn ? (
                          <ConfirmButton action={reopenVisitAction.bind(null, contract.id, v.id)} label="Not done" variant="ghost" confirm="Mark this visit as not done? Its note stays." />
                        ) : (
                          <div className="flex min-w-56 flex-wrap items-start gap-x-4 gap-y-2">
                            <details>
                              <summary className={summary}>Mark done</summary>
                              <ActionForm action={markVisitDoneAction.bind(null, contract.id, v.id)} submitLabel="Mark done" className="mt-2">
                                <Field label="Done on" name="doneOn" id={`doneOn-${v.id}`}>
                                  <Input id={`doneOn-${v.id}`} name="doneOn" type="date" defaultValue={isoDay(now)} required />
                                  <FieldError name="doneOn" />
                                </Field>
                                <Field label="Request" name="requestNumber" id={`requestNumber-${v.id}`} hint="Optional. The number of the request it was done under.">
                                  <Input id={`requestNumber-${v.id}`} name="requestNumber" inputMode="numeric" />
                                  <FieldError name="requestNumber" />
                                </Field>
                                <Field label="Note" name="note" id={`note-${v.id}`} hint="Optional. What was checked or found.">
                                  <Textarea id={`note-${v.id}`} name="note" rows={2} />
                                  <FieldError name="note" />
                                </Field>
                              </ActionForm>
                            </details>
                            <details>
                              <summary className={summary}>Move</summary>
                              <ActionForm action={saveVisitAction.bind(null, contract.id, v.id)} submitLabel="Move" className="mt-2">
                                <Field label="Planned for" name="plannedFor" id={`plannedFor-${v.id}`}>
                                  <Input id={`plannedFor-${v.id}`} name="plannedFor" type="date" defaultValue={isoDay(v.plannedFor)} required />
                                  <FieldError name="plannedFor" />
                                </Field>
                                <Field label="Site" name="siteId" id={`siteId-${v.id}`}>
                                  <Select id={`siteId-${v.id}`} name="siteId" options={siteOptions} placeholder="— Not set —" defaultValue={v.siteId ?? ""} />
                                  <FieldError name="siteId" />
                                </Field>
                              </ActionForm>
                            </details>
                            <ConfirmButton action={removeVisitAction.bind(null, contract.id, v.id)} label="Remove" variant="ghost" confirm={`Take the visit planned for ${isoDay(v.plannedFor)} off the plan?`} />
                          </div>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
              </div>
            ) : null}
            {canEdit ? (
              <details className="mt-4">
                <summary className={summary}>Plan one more visit</summary>
                <ActionForm action={saveVisitAction.bind(null, contract.id, null)} submitLabel="Plan visit" className="mt-2">
                  <Field label="Planned for" name="plannedFor" id="plannedFor-new">
                    <Input id="plannedFor-new" name="plannedFor" type="date" min={isoDay(contract.startDate)} max={isoDay(contract.endDate)} required />
                    <FieldError name="plannedFor" />
                  </Field>
                  <Field label="Site" name="siteId" id="siteId-new">
                    <Select id="siteId-new" name="siteId" options={siteOptions} placeholder="— Not set —" defaultValue="" />
                    <FieldError name="siteId" />
                  </Field>
                </ActionForm>
              </details>
            ) : null}
          </Card>

          <Card className="mt-6 p-5" data-contract-requests>
            <h2 className="text-base font-semibold text-sd-title">Requests</h2>
            <p className="mt-1 text-sm text-sd-text">
              {contract._count.requests
                ? `${contract._count.requests} ${contract._count.requests === 1 ? "request falls" : "requests fall"} under this contract, ${openRequests} still open. To list them all, add the Service contract column or filter in Requests.`
                : "No request falls under this contract yet. A request does when it is made for this customer, at a site the contract covers, while the contract is in force."}
            </p>
            {can(user, "reports", "view") ? (
              <p className="mt-2 text-sm">
                <Link href={`/print/customers/${customer.id}/service-report`} target="_blank" className="text-indigo-700 hover:underline" data-monthly-report>
                  Monthly service report for {customer.name}
                </Link>
              </p>
            ) : null}
            {requests.length ? (
              <ul className="mt-3 space-y-1 text-[0.8125rem]">
                {requests.map((r) => (
                  <li key={r.number}>
                    <Link href={`/requests/${r.number}`} className="text-indigo-700 hover:underline">
                      #{r.number} {r.subject}
                    </Link>
                    <span className="text-sd-muted">
                      {" "}
                      · {r.status.name} · {dayText(r.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card className="mt-6 p-5" data-contract-renewal>
            <h2 className="text-base font-semibold text-sd-title">Renewal and end</h2>
            {contract.renewedFrom ? (
              <p className="mt-1 text-sm text-sd-text">
                This is the renewal of{" "}
                <Link href={`/service-contracts/${contract.renewedFrom.id}`} className="text-indigo-700 hover:underline">
                  {serviceContractRef(contract.renewedFrom.number)}
                </Link>
                .
              </p>
            ) : null}
            {contract.renewedBy ? (
              <p className="mt-1 text-sm text-sd-text">
                Renewed as{" "}
                <Link href={`/service-contracts/${contract.renewedBy.id}`} className="text-indigo-700 hover:underline">
                  {serviceContractRef(contract.renewedBy.number)}
                </Link>
                .
              </p>
            ) : contract.canceledAt ? null : canEdit && can(user, "contracts", "create") ? (
              <details className="mt-2">
                <summary className={summary}>Renew</summary>
                <p className="mt-2 max-w-2xl text-sm text-sd-text">
                  The renewal is a new contract on the same terms, sites and SLAs. It starts on {dayText(new Date(contract.endDate.getTime() + DAY_MS))}, the day after this one ends, and its visits are planned afresh.
                </p>
                <ActionForm action={renewServiceContractAction.bind(null, contract.id)} submitLabel="Renew" className="mt-2">
                  <Field label="Renewal ends" name="endDate" id="renew-endDate">
                    <Input id="renew-endDate" name="endDate" type="date" defaultValue={isoDay(yearOn(contract.endDate))} required />
                    <FieldError name="endDate" />
                  </Field>
                  <Field label="New value" name="value" id="renew-value" hint={contract.value !== null ? `Leave empty to keep ${money(contract.value)}.` : "Optional."}>
                    <Input id="renew-value" name="value" inputMode="decimal" />
                    <FieldError name="value" />
                  </Field>
                </ActionForm>
              </details>
            ) : null}
            {canEdit ? (
              contract.canceledAt ? (
                <div className="mt-3">
                  <ConfirmButton action={reinstateServiceContractAction.bind(null, contract.id)} label="Take the cancellation back" confirm="Put this contract back in force for the rest of its term?" />
                </div>
              ) : (
                <details className="mt-3">
                  <summary className={summary}>Cancel this contract</summary>
                  <p className="mt-2 max-w-2xl text-sm text-sd-text">From then on new requests do not fall under it. Requests already under it keep it, and nothing is deleted.</p>
                  <ActionForm action={cancelServiceContractAction.bind(null, contract.id)} submitLabel="Cancel contract" className="mt-2">
                    <Field label="Reason" name="reason" id="cancel-reason" hint="Optional.">
                      <Input id="cancel-reason" name="reason" maxLength={500} />
                    </Field>
                  </ActionForm>
                </details>
              )
            ) : null}
            {canDelete ? (
              <div className="mt-4 border-t border-sd-border pt-3">
                <ConfirmButton action={deleteServiceContractAction.bind(null, contract.id)} label="Delete" variant="danger" confirm="Delete this contract? This cannot be undone. A contract with requests or visits done is refused; cancel that one instead." />
              </div>
            ) : null}
          </Card>
        </>
      ) : null}
    </div>
  );
}