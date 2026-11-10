import { formatMoney, moneyFormatter } from "@/lib/money";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ListScreen, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { orderTotal, PURCHASE_STATUS_LABEL, purchaseWhereFor } from "@/lib/purchases/service";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const VIEWS = { open: "Open", approval: "Waiting for approval", receiving: "To receive", closed: "Closed", all: "All" } as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 25;

export default async function PurchasesPage({ searchParams }: PageProps<"/purchases">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const scope = purchaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const page = pageNumber(sp.page);
  const byView: Record<View, Prisma.PurchaseOrderWhereInput> = {
    open: { status: { notIn: ["RECEIVED", "CLOSED", "CANCELLED"] } },
    approval: { status: "PENDING_APPROVAL" },
    receiving: { status: { in: ["ORDERED", "PARTLY_RECEIVED"] } },
    closed: { status: { in: ["RECEIVED", "CLOSED", "CANCELLED"] } },
    all: {},
  };
  const where: Prisma.PurchaseOrderWhereInput = { AND: [scope, byView[view]] };
  const canCreate = can(user, "purchases", "create");
  const [rows, total, settings, templates] = await Promise.all([
    db.purchaseOrder.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { vendor: { select: { name: true } }, requestedBy: { select: { name: true } }, lines: { select: { quantity: true, unitPrice: true } } },
    }),
    db.purchaseOrder.count({ where }),
    getSetting("operations"),
    canCreate ? db.purchaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  return (
    <ListScreen
      selector={<ViewSelector title={VIEWS[view]} label="Purchase views" current={view} views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/purchases?view=${v}` }))} />}
      toolbar={canCreate ? <NewSplitButton href="/purchases/new" label="New purchase order" templates={templates} templateHref={(id) => `/purchases/new?template=${encodeURIComponent(id)}`} /> : null}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/purchases?view=${view}&page=${n}`} />}
    >
      <Table flush head={["Number", "Title", "Vendor", "Total", "Status", "Raised by", "Raised"]} empty="No purchase orders here.">
        {rows.map((p) => (
          <tr key={p.id}>
            <Td className="whitespace-nowrap text-sd-label">
              {settings.purchasePrefix}
              {p.number}
            </Td>
            <Td>
              <Link href={`/purchases/${p.id}`} className={rowTitleLink}>
                {p.title}
              </Link>
            </Td>
            <Td>{p.vendor?.name ?? "—"}</Td>
            <Td className="tabular-nums">{p.currency ? formatMoney(orderTotal(p.lines, p), p.currency) : money(orderTotal(p.lines, p))}</Td>
            <Td>
              <Badge color={PURCHASE_STATUS_LABEL[p.status].color}>{PURCHASE_STATUS_LABEL[p.status].label}</Badge>
            </Td>
            <Td>{p.requestedBy.name}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(p.createdAt)}</Td>
          </tr>
        ))}
      </Table>
    </ListScreen>
  );
}
