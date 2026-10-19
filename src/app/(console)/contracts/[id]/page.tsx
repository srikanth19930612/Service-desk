import { moneyFormatter } from "@/lib/money";
import { RecordFieldValues } from "@/components/record-field-inputs";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, Table, Td } from "@/components/ui";
import { ActionGroup, ActionsMenu, BackButton, groupItem, ModuleIcon, PropertiesPanel, PropRow, RecordScreen } from "@/components/screens";
import { HistoryTab } from "@/components/work-tabs";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractWhereFor } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { contractAssetAction, renewAction, trashContractAction } from "../actions";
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
};

export default async function ContractPage({ params }: PageProps<"/contracts/[id]">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const { id } = await params;
  const scope = contractWhereFor(user, "view");
  const c = scope
    ? await db.contract.findFirst({
        where: { AND: [scope, { id }] },
        include: {
          vendor: { select: { name: true } },
          contractType: { select: { name: true } },
          owner: { select: { name: true } },
          renewedFrom: { select: { id: true, number: true } },
          renewedBy: { select: { id: true, number: true } },
          parent: { select: { id: true, number: true, name: true } },
          children: { where: { isDeleted: false }, select: { id: true, number: true, name: true, startDate: true, endDate: true, notifyDaysBefore: true }, orderBy: { number: "asc" } },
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
        canDelete ? (
          <ActionsMenu>
            <ConfirmButton action={trashContractAction.bind(null, id)} label="Delete" variant="menu" confirm="Delete this contract?" />
          </ActionsMenu>
        ) : null
      }
      icon={<ModuleIcon module="contract" size="lg" />}
      reference={ref(c.number)}
      title={c.name}
      aside={
        <PropertiesPanel>
          <PropRow label="Contract ID">{ref(c.number)}</PropRow>
          <PropRow label="State">
            <Badge color={CONTRACT_STATE_LABEL[state].color} shape="square">
              {CONTRACT_STATE_LABEL[state].label}
            </Badge>
          </PropRow>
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

      {canEdit && !c.renewedBy && c.endDate && can(user, "contracts", "create") ? (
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
      <section>
        <h2 className="mb-2 font-semibold">History</h2>
        <HistoryTab entity={{ type: "Contract", id }} labels={HISTORY} />
      </section>
    </RecordScreen>
  );
}
