import Link from "next/link";
import { redirect } from "next/navigation";
import { Fragment, type ReactNode } from "react";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { SelectAll } from "@/components/select-all";
import { ListScreen, listToolButton, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { Badge, Table, Td } from "@/components/ui";
import type { Prisma } from "@/generated/prisma/client";
import { dayText } from "@/lib/history-values";
import { can, requireUser } from "@/lib/auth/session";
import { CONTRACT_STATE_LABEL, contractState, contractTrashWhereFor, contractWhereFor } from "@/lib/contracts/service";
import { trashDays } from "@/lib/retention";
import { CONTRACT_VIEWS, contractViewOf, contractViewWhere } from "@/lib/contracts/views";
import { contractFilterOf, contractFilterWhere, contractListHref } from "@/lib/contracts/list-filter";
import { FilterChips } from "@/components/filter-chips";
import { db } from "@/lib/db";
import { listColumnsFor } from "@/lib/list-columns-store";
import { moneyFormatter } from "@/lib/money";
import { pageNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { bulkTrashContractsAction, trashedContractsAction } from "./actions";

const PAGE_SIZE = 25;
const FORM = "contract-bulk";
const day = dayText;

/** The reference's contract list: its views, newest contract first, and the trash. */
export default async function ContractsPage({ searchParams }: PageProps<"/contracts">) {
  const user = await requireUser();
  const scope = contractWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const trashScope = contractTrashWhereFor(user);
  let view = contractViewOf(sp.view);
  if (view === "trash" && !trashScope) view = "all";
  const page = pageNumber(sp.page);
  const canCreate = can(user, "contracts", "create");
  const canDelete = can(user, "contracts", "delete");
  const now = new Date();
  // Phase 373: a site, type or vendor set by a dashboard link narrows every view but the trash.
  const filter = contractFilterOf(sp);
  const where: Prisma.ContractWhereInput = view === "trash" ? trashScope! : { AND: [scope, contractViewWhere(view, now), ...contractFilterWhere(filter)] };
  const named = { select: { name: true } };
  const [rows, total, settings, templates] = await Promise.all([
    db.contract.findMany({ where, orderBy: view === "trash" ? [{ deletedAt: "desc" }] : [{ number: "desc" }], include: { vendor: named, owner: named, contractType: named }, take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE }),
    db.contract.count({ where }),
    getSetting("operations"),
    canCreate ? db.contractTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  const ref = (n: number) => `${settings.contractPrefix}${n}`;
  const [columns, money] = await Promise.all([listColumnsFor(user.id, "contracts"), moneyFormatter()]);
  const views = [
    ...Object.entries(CONTRACT_VIEWS).map(([key, label]) => ({ key, label, href: contractListHref(key, filter) })),
    ...(trashScope ? [{ key: "trash", label: "Trashed Contracts", href: "/contracts?view=trash" }] : []),
  ];
  const [siteName, typeName, vendorName] = await Promise.all([
    filter.site && filter.site !== "none" ? db.site.findUnique({ where: { id: filter.site }, select: { name: true } }) : null,
    filter.type && filter.type !== "none" ? db.contractType.findUnique({ where: { id: filter.type }, select: { name: true } }) : null,
    filter.vendor && filter.vendor !== "none" ? db.vendor.findUnique({ where: { id: filter.vendor }, select: { name: true } }) : null,
  ]);
  const chips = view === "trash" ? [] : [
    // Phase 405: the words searched for (the search's "Show all" link, or the toolbar's box).
    filter.q ? { what: "search", label: `Search: ${filter.q}`, clearHref: contractListHref(view, { ...filter, q: "" }) } : null,
    filter.site ? { what: "site", label: `Site: ${filter.site === "none" ? "No site" : (siteName?.name ?? "Removed site")}`, clearHref: contractListHref(view, { ...filter, site: "" }) } : null,
    filter.type ? { what: "type", label: `Type: ${filter.type === "none" ? "No type" : (typeName?.name ?? "Removed type")}`, clearHref: contractListHref(view, { ...filter, type: "" }) } : null,
    filter.vendor ? { what: "vendor", label: `Vendor: ${filter.vendor === "none" ? "No vendor" : (vendorName?.name ?? "Removed vendor")}`, clearHref: contractListHref(view, { ...filter, vendor: "" }) } : null,
  ].filter((c) => c !== null);
  const tick = (id: string, number: number) => <input type="checkbox" form={FORM} name="ids" value={id} aria-label={`Select ${ref(number)}`} className="h-4 w-4 accent-indigo-600" />;

  if (view === "trash") {
    return (
      <ListScreen
        selector={<ViewSelector title="Trashed Contracts" count={String(total)} label="Contract views" current={view} views={views} />}
        toolbar={
          <>
            <button type="submit" form={FORM} name="op" value="restore" className={listToolButton}>
              Restore
            </button>
            <button type="submit" form={FORM} name="op" value="purge" className={listToolButton}>
              Delete
            </button>
            <span className="rounded bg-amber-50 px-2 py-0.5 text-[0.8rem] text-amber-800">Contracts in the trash are deleted for good after {await trashDays()} days.</span>
          </>
        }
        paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/contracts?view=trash&page=${n}`} />}
      >
        <BulkForm id={FORM} action={trashedContractsAction} confirm={{ purge: "Delete the selected contracts for good? This cannot be undone." }} />
        <Table flush head={[<SelectAll key="all" name="ids" form={FORM} label="Select all contracts" />, "ID", "Contracts", "Active From", "Active Till", "Owner", "Vendor", "Deleted Time"]} empty="No contracts in the trash.">
          {rows.map((c) => (
            <tr key={c.id}>
              <Td>{tick(c.id, c.number)}</Td>
              <Td className="whitespace-nowrap text-sd-label">{ref(c.number)}</Td>
              <Td>{c.name}</Td>
              <Td className="whitespace-nowrap">{day(c.startDate)}</Td>
              <Td className="whitespace-nowrap">{c.endDate ? day(c.endDate) : "Indefinite"}</Td>
              <Td>{c.owner?.name ?? "—"}</Td>
              <Td>{c.vendor?.name ?? "—"}</Td>
              <Td className="whitespace-nowrap">{c.deletedAt ? formatDateTime(c.deletedAt) : "—"}</Td>
            </tr>
          ))}
        </Table>
      </ListScreen>
    );
  }

  return (
    <ListScreen
      selector={<ViewSelector title={CONTRACT_VIEWS[view]} count={String(total)} label="Contract views" current={view} views={views} />}
      toolbar={
        <>
          <ToolbarSearch label="Search contracts" value={filter.q} keep={{ view: view === "all" ? "" : view, site: filter.site, type: filter.type, vendor: filter.vendor }} />
          <ListColumnsMenu list="contracts" shown={columns} />
          {canCreate ? <NewSplitButton href="/contracts/new" label="New contract" templates={templates} templateHref={(id) => `/contracts/new?template=${encodeURIComponent(id)}`} /> : null}
          {canDelete ? (
            <button type="submit" form={FORM} name="op" value="trash" className={listToolButton}>
              Delete
            </button>
          ) : null}
        </>
      }
      filter={<FilterChips chips={chips} />}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => contractListHref(view, filter, n)} />}
    >
      {canDelete ? <BulkForm id={FORM} action={bulkTrashContractsAction} confirm={{ trash: "Move the selected contracts to the trash?" }} /> : null}
      <Table flush head={[...(canDelete ? [<SelectAll key="all" name="ids" form={FORM} label="Select all contracts" />] : []), "Contract ID", "Name", ...columns.map((c) => c.label)]} empty="No contracts here.">
        {rows.map((c) => {
          const state = CONTRACT_STATE_LABEL[contractState(c, now)];
          const cells: Record<string, ReactNode> = {
            activeFrom: <Td className="whitespace-nowrap">{day(c.startDate)}</Td>,
            activeTill: <Td className="whitespace-nowrap">{c.endDate ? day(c.endDate) : "Indefinite"}</Td>,
            status: (
              <Td>
                <Badge color={state.color}>{state.label}</Badge>
              </Td>
            ),
            vendor: <Td>{c.vendor?.name ?? "—"}</Td>,
            owner: <Td>{c.owner?.name ?? "—"}</Td>,
            type: <Td>{c.contractType?.name ?? "—"}</Td>,
            value: <Td className="whitespace-nowrap">{c.value !== null ? money(c.value) : "—"}</Td>,
            created: <Td className="whitespace-nowrap">{formatDateTime(c.createdAt)}</Td>,
          };
          return (
            <tr key={c.id}>
              {canDelete ? <Td>{tick(c.id, c.number)}</Td> : null}
              <Td className="whitespace-nowrap text-sd-label">{ref(c.number)}</Td>
              <Td>
                <Link href={`/contracts/${c.id}`} className={rowTitleLink}>
                  {c.name}
                </Link>
              </Td>
              {columns.map((col) => (
                <Fragment key={col.key}>{cells[col.key]}</Fragment>
              ))}
            </tr>
          );
        })}
      </Table>
    </ListScreen>
  );
}
