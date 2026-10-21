import { moneyFormatter } from "@/lib/money";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Table, Td, Textarea } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, MenuDisclosure, MenuItem, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { HistoryTab } from "@/components/work-tabs";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { composeDraft, contractConversations, type ComposeKind } from "@/lib/contracts/mails";
import { formatDateTime } from "@/lib/time";
import { addContractNoteAction, cancelContractAction, contractAssetAction, renewAction, sendContractEmailAction, trashContractAction } from "../actions";
import { requestWhereFor } from "@/lib/requests/scope";
import { formatRef } from "@/lib/requests/ref";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const HISTORY = {
  "contract.created": "Contract added",
  "contract.updated": "Updated",
  "contract.renewed": "Renewed",
  "contract.deleted": "Deleted",
  "contract.asset_linked": "Asset linked",
  "contract.asset_unlinked": "Asset unlinked",
  "contract.request_linked": "Request linked",
  "contract.request_unlinked": "Request unlinked",
  "contract.canceled": "Canceled",
  "contract.note_added": "Note added",
  "contract.emailed_owner": "Emailed the owner",
  "contract.emailed_vendor": "Emailed the vendor",
};
const TABS = [
  ["details", "Details"],
  ["conversations", "Conversations"],
  ["history", "History"],
] as const;

export default async function ContractPage({ params, searchParams }: PageProps<"/contracts/[id]">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const tab = String(sp.tab ?? "details");
  const scope = contractWhereFor(user, "view");
  const c = scope
    ? await db.contract.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          vendor: { select: { name: true, email: true } },
          contractType: { select: { name: true } },
          owner: { select: { name: true, isActive: true } },
          renewedFrom: { select: { id: true, number: true } },
          renewedBy: { select: { id: true, number: true } },
          parent: { select: { id: true, number: true, name: true } },
          children: { where: { isDeleted: false }, select: { id: true, number: true, name: true, startDate: true, endDate: true, notifyDaysBefore: true, canceledAt: true }, orderBy: { number: "asc" } },
          sites: { include: { site: { select: { name: true } } } },
          licenses: { include: { software: { select: { name: true } } }, orderBy: { name: "asc" } },
        },
      })
    : null;
  if (!c) notFound();
  const editScope = contractWhereFor(user, "edit");
  const deleteScope = contractWhereFor(user, "delete");
  const assetScope = assetWhereFor(user, "view");
  const requestScope = requestWhereFor(user, "view");
  const [canEdit, canDelete, settings, assets, notifyUsers, requests, requestSettings] = await Promise.all([
    editScope ? db.contract.count({ where: { AND: [editScope, { id }] } }).then(Boolean) : false,
    deleteScope ? db.contract.count({ where: { AND: [deleteScope, { id }] } }).then(Boolean) : false,
    getSetting("operations"),
    assetScope ? db.contractAsset.findMany({ where: { contractId: id, asset: assetScope }, include: { asset: { include: { state: true } } } }) : [],
    db.user.findMany({ where: { id: { in: c.notifyUserIds } }, select: { name: true } }),
    // Requests that invoked this contract, as far as this person may see them.
    requestScope
      ? db.requestContract.findMany({
          where: { contractId: id, request: requestScope },
          include: { request: { select: { number: true, kind: true, subject: true, status: { select: { name: true } } } } },
          orderBy: { createdAt: "asc" },
        })
      : [],
    getSetting("requests"),
  ]);
  const state = contractState(c);
  const ref = (n: number) => `${settings.contractPrefix}${n}`;
  const base = `/contracts/${id}`;
  const canceled = Boolean(c.canceledAt);
  const canEmail = { owner: canEdit && Boolean(c.owner?.isActive), vendor: canEdit && Boolean(c.vendor?.email) };
  const composing = (sp.compose === "owner" || sp.compose === "vendor") && canEmail[sp.compose] ? (sp.compose as ComposeKind) : null;

  return (
    <RecordScreen
      actions={
        <>
          <BackButton href="/contracts" label="contracts" />
          {canEdit ? (
            <ActionGroup>
              <Link href={`/contracts/${id}/edit`} className={groupItem}>
                Edit
              </Link>
            </ActionGroup>
          ) : null}
        </>
      }
      menu={
        canDelete || canEdit ? (
          <ActionsMenu>
            {canEdit && !canceled ? (
              <MenuDisclosure item="cancel" label="Cancel Contract">
                <ActionForm action={cancelContractAction.bind(null, id)} submitLabel="Cancel contract" className="space-y-2">
                  <Field label="Reason" name="reason" id="cancel-reason">
                    <Textarea name="reason" id="cancel-reason" rows={3} />
                    <FieldError name="reason" />
                  </Field>
                  <p className="text-xs text-slate-500">No more reminders, requests or renewals. The owner and the people to notify hear.</p>
                </ActionForm>
              </MenuDisclosure>
            ) : null}
            {canEdit ? <MenuItem href={`${base}?tab=conversations#add-note`}>Add Note</MenuItem> : null}
            {canEmail.owner ? <MenuItem href={`${base}?tab=conversations&compose=owner`}>Email the Owner</MenuItem> : null}
            {canEmail.vendor ? <MenuItem href={`${base}?tab=conversations&compose=vendor`}>Email the Vendor</MenuItem> : null}
            {canDelete ? <ConfirmButton action={trashContractAction.bind(null, id)} label="Delete" variant="menu" confirm="Delete this contract?" /> : null}
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="contract" size="lg" />}
      reference={ref(c.number)}
      title={c.name}
      tabs={TABS.map(([key, label]) => ({ key, label, href: `${base}?tab=${key}` }))}
      current={tab}
      aside={
        <PropertiesPanel>
          <PropRow label="Contract ID">{ref(c.number)}</PropRow>
          <PropRow label="State">
            <Badge color={CONTRACT_STATE_LABEL[state].color} shape="square">
              {CONTRACT_STATE_LABEL[state].label}
            </Badge>
          </PropRow>
          {c.canceledAt ? <PropRow label="Canceled on">{day(c.canceledAt)}</PropRow> : null}
          <PropRow label="Type">{c.contractType?.name}</PropRow>
          <PropRow label="Vendor">{c.vendor?.name}</PropRow>
          {/* Start and end on one line, as "2026-01-01 to 2027-01-01". */}
          <PropRow label="Term">
            {day(c.startDate)} to {c.endDate ? day(c.endDate) : "no end date (indefinite)"}
          </PropRow>
          <PropRow label="Value">{c.value !== null ? money(c.value) : null}</PropRow>
          <PropRow label="Owner">{c.owner?.name}</PropRow>
          <PropRow label="Notify">
            <div>{c.notifyDaysBefore} days before the end</div>
            <div className="text-[0.8rem] font-normal text-sd-muted">to {[c.owner?.name, ...notifyUsers.map((u) => u.name), ...c.emailsToNotify].filter(Boolean).join(", ") || "nobody"}</div>
          </PropRow>
          {c.requestBeforeDays !== null ? <PropRow label="Raise a request">{c.requestBeforeDays} days before the end</PropRow> : null}
          <PropRow label="Auto renew">{c.autoRenew ? (c.prolongationMonths ? `Yes, by ${c.prolongationMonths} month${c.prolongationMonths === 1 ? "" : "s"}` : "Yes") : "No"}</PropRow>
          {c.renewedFrom ? (
            <PropRow label="Renewal of">
              <Link href={`/contracts/${c.renewedFrom.id}`} className="text-indigo-700 hover:underline">
                {ref(c.renewedFrom.number)}
              </Link>
            </PropRow>
          ) : null}
          {c.renewedBy ? (
            <PropRow label="Renewed as">
              <Link href={`/contracts/${c.renewedBy.id}`} className="text-indigo-700 hover:underline">
                {ref(c.renewedBy.number)}
              </Link>
            </PropRow>
          ) : null}
          {c.parent ? (
            <PropRow label="Part of">
              <Link href={`/contracts/${c.parent.id}`} className="text-indigo-700 hover:underline">
                {ref(c.parent.number)} {c.parent.name}
              </Link>
            </PropRow>
          ) : null}
          <PropRow label="Sites">{c.sites.length ? c.sites.map((s) => s.site.name).join(", ") : null}</PropRow>
        </PropertiesPanel>
      }
    >
      {tab === "conversations" ? (
        <Conversations id={id} canEdit={canEdit} composing={composing} />
      ) : tab === "history" ? (
        <HistoryTab entity={{ type: "Contract", id }} labels={HISTORY} />
      ) : (
        <div className="space-y-4">
          {c.canceledAt ? (
            <div className="max-w-3xl rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              Canceled on {day(c.canceledAt)}. Reason: <span className="whitespace-pre-wrap">{c.cancelReason}</span>
            </div>
          ) : null}
          {c.description ? <p className="mt-2 max-w-3xl text-sm whitespace-pre-wrap text-slate-700">{c.description}</p> : null}
          {c.supportDetails ? (
            <div className="mt-2 max-w-3xl text-sm">
              <div className="text-xs font-medium text-slate-500">Support details</div>
              <p className="whitespace-pre-wrap text-slate-700">{c.supportDetails}</p>
            </div>
          ) : null}
          <RecordFieldValues module="CONTRACT" values={c.customFields} />

      {c.licenses.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Software licences</h2>
          <Table head={["Licence", "Software", "Seats", "Expires"]}>
            {c.licenses.map((l) => (
              <tr key={l.id}>
                <Td>
                  <Link href={`/assets/software/licenses/${l.id}`} className="text-indigo-700 hover:underline">
                    {l.name}
                  </Link>
                </Td>
                <Td>{l.software.name}</Td>
                <Td>{l.seats ?? "Unlimited"}</Td>
                <Td>{l.expiresAt ? day(l.expiresAt) : "—"}</Td>
              </tr>
            ))}
          </Table>
        </section>
      ) : null}
      {requests.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Requests that invoked this contract</h2>
          <Table head={["Request", "Subject", "Status"]}>
            {requests.map((l) => (
              <tr key={l.requestId}>
                <Td className="whitespace-nowrap">
                  <Link href={`/requests/${l.request.number}`} className="text-indigo-700 hover:underline">
                    {formatRef(l.request, requestSettings)}
                  </Link>
                </Td>
                <Td>{l.request.subject}</Td>
                <Td>{l.request.status.name}</Td>
              </tr>
            ))}
          </Table>
        </section>
      ) : null}
      {c.children.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Child contracts</h2>
          <Table head={["Contract", "Ends", "State"]}>
            {c.children.map((k) => {
              const st = contractState(k);
              return (
                <tr key={k.id}>
                  <Td>
                    <Link href={`/contracts/${k.id}`} className="text-indigo-700 hover:underline">
                      {ref(k.number)}
                    </Link>{" "}
                    {k.name}
                  </Td>
                  <Td>{k.endDate ? day(k.endDate) : "No end date"}</Td>
                  <Td>
                    <Badge color={CONTRACT_STATE_LABEL[st].color}>{CONTRACT_STATE_LABEL[st].label}</Badge>
                  </Td>
                </tr>
              );
            })}
          </Table>
        </section>
      ) : null}

      {canEdit && !canceled && !c.renewedBy && c.endDate && can(user, "contracts", "create") ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Renew</h2>
          <ActionForm action={renewAction.bind(null, id)} submitLabel="Renew" className="flex flex-wrap items-end gap-3">
            <Field label="New end date" name="endDate" id="renew-end">
              <Input name="endDate" id="renew-end" type="date" />
              <FieldError name="endDate" />
            </Field>
          </ActionForm>
          <p className="mt-1 text-xs text-slate-500">Creates a new contract starting the day after this one ends, with the same assets.</p>
        </Card>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-semibold">Covered assets</h2>
        <Table head={["Tag", "Name", "State", ""]} empty="No assets linked.">
          {assets.map((a) => (
            <tr key={a.assetId}>
              <Td>{a.asset.tag}</Td>
              <Td>
                <Link href={`/assets/${a.assetId}`} className="text-indigo-700 hover:underline">
                  {a.asset.name}
                </Link>
              </Td>
              <Td>
                <Badge color={a.asset.state.color}>{a.asset.state.name}</Badge>
              </Td>
              <Td className="text-right">
                {canEdit ? (
                  <ActionForm action={contractAssetAction.bind(null, id, false)} submitLabel="Unlink" className="inline">
                    <input type="hidden" name="assetId" value={a.assetId} />
                  </ActionForm>
                ) : null}
              </Td>
            </tr>
          ))}
        </Table>
        {canEdit ? (
          <ActionForm action={contractAssetAction.bind(null, id, true)} submitLabel="Link asset" className="flex flex-wrap items-end gap-3">
            <Field label="Asset tag" name="assetTag" id="contract-asset-tag">
              <Input name="assetTag" id="contract-asset-tag" placeholder="AST-12" className="w-40" />
              <FieldError name="assetTag" />
            </Field>
          </ActionForm>
        ) : null}
      </section>
        </div>
      )}
    </RecordScreen>
  );
}

/** Mails sent about the contract and its notes, with Add Note and the Email the Owner / Vendor form. */
async function Conversations({ id, canEdit, composing }: { id: string; canEdit: boolean; composing: ComposeKind | null }) {
  const [items, draft] = await Promise.all([contractConversations(id), composing ? composeDraft(id, composing) : null]);
  return (
    <div className="max-w-3xl space-y-4">
      {composing && draft?.to ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">{composing === "owner" ? "Email the Owner" : "Email the Vendor"}</h2>
          <ActionForm action={sendContractEmailAction.bind(null, id, composing)} submitLabel="Send" className="space-y-3">
            <div className="text-sm">
              <span className="text-slate-500">To:</span> {draft.to.name} &lt;{draft.to.email}&gt;
            </div>
            <Field label="Subject" name="subject" id="compose-subject">
              <Input name="subject" id="compose-subject" defaultValue={draft.subject} />
              <FieldError name="subject" />
            </Field>
            <Field label="Message" name="body" id="compose-body">
              <Textarea name="body" id="compose-body" rows={8} defaultValue={draft.body} />
              <FieldError name="body" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {canEdit ? (
        <Card className="p-4" id="add-note">
          <h2 className="mb-2 text-sm font-semibold">Add Note</h2>
          <ActionForm action={addContractNoteAction.bind(null, id)} submitLabel="Add note" className="space-y-2">
            <Field label="Note" name="body" id="contract-note">
              <Textarea name="body" id="contract-note" rows={3} />
              <FieldError name="body" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}
      {items.length ? (
        <ul className="space-y-3">
          {items.map((i) => (
            <li key={`${i.kind}-${i.id}`} data-conversation={i.kind} className="rounded border border-sd-border bg-white p-3">
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <Badge shape="square" color={i.kind === "note" ? "#f59e0b" : "#4f46e5"}>
                  {i.kind === "note" ? "Note" : "Email"}
                </Badge>
                <span className="font-medium">{i.title}</span>
                <span className="text-xs text-slate-500">
                  {i.kind === "note" ? `by ${i.who}` : `to ${i.who}`} · {formatDateTime(i.at)}
                </span>
              </div>
              <p className="mt-2 text-sm whitespace-pre-wrap text-slate-700">{i.body}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No conversations yet.</p>
      )}
    </div>
  );
}
