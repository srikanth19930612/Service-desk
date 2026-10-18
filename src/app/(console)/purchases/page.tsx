import { moneyFormatter } from "@/lib/money";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { orderTotal, PURCHASE_STATUS_LABEL, purchaseWhereFor } from "@/lib/purchases/service";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

const VIEWS = { open: "Open", approval: "Waiting for approval", receiving: "To receive", closed: "Closed", all: "All" } as const;
type View = keyof typeof VIEWS;

export default async function PurchasesPage({ searchParams }: PageProps<"/purchases">) {
  const money = await moneyFormatter();
  const user = await requireUser();
  const scope = purchaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "open") as View;
  const byView: Record<View, Prisma.PurchaseOrderWhereInput> = {
    open: { status: { notIn: ["RECEIVED", "CANCELLED"] } },
    approval: { status: "PENDING_APPROVAL" },
    receiving: { status: { in: ["ORDERED", "PARTLY_RECEIVED"] } },
    closed: { status: { in: ["RECEIVED", "CANCELLED"] } },
    all: {},
  };
  const [rows, settings] = await Promise.all([
    db.purchaseOrder.findMany({
      where: { AND: [scope, byView[view]] },
      orderBy: { createdAt: "desc" },
      take: 500,
      include: { vendor: { select: { name: true } }, requestedBy: { select: { name: true } }, lines: { select: { quantity: true, unitPrice: true } } },
    }),
    getSetting("operations"),
  ]);
  return (
    <div>
      <PageHeader
        title="Purchase orders"
        description="Raise, approve, order and receive. Received products become assets in store."
        actions={can(user, "purchases", "create") ? <ButtonLink href="/purchases/new">New purchase order</ButtonLink> : null}
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Purchase views">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link key={v} href={`/purchases?view=${v}`} className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}>
            {VIEWS[v]}
          </Link>
        ))}
      </nav>
      <Table head={["Number", "Title", "Vendor", "Total", "Status", "Raised by", "Raised"]} empty="No purchase orders here.">
        {rows.map((p) => (
          <tr key={p.id}>
            <Td className="whitespace-nowrap text-slate-500">
              {settings.purchasePrefix}
              {p.number}
            </Td>
            <Td>
              <Link href={`/purchases/${p.id}`} className="font-medium text-indigo-700 hover:underline">
                {p.title}
              </Link>
            </Td>
            <Td>{p.vendor?.name ?? "—"}</Td>
            <Td className="tabular-nums">{money(orderTotal(p.lines, p))}</Td>
            <Td>
              <Badge color={PURCHASE_STATUS_LABEL[p.status].color}>{PURCHASE_STATUS_LABEL[p.status].label}</Badge>
            </Td>
            <Td>{p.requestedBy.name}</Td>
            <Td className="whitespace-nowrap">{formatDateTime(p.createdAt)}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
