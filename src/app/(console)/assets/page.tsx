import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

const VIEWS = {
  all: "All",
  in_store: "In store",
  in_use: "In use",
  loans: "On loan",
  overdue: "Overdue loans",
  warranty: "Warranty ending (60 days)",
  unconfirmed: "Not yet confirmed",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = 50;

export default async function AssetsPage({ searchParams }: PageProps<"/assets">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "all") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const now = new Date();

  const byView: Record<View, Prisma.AssetWhereInput> = {
    all: {},
    in_store: { state: { systemKey: "in_store" } },
    in_use: { state: { systemKey: "in_use" } },
    loans: { loans: { some: { returnedAt: null } } },
    overdue: { loans: { some: { returnedAt: null, dueAt: { lt: now } } } },
    warranty: { warrantyExpiry: { gte: now, lte: new Date(now.getTime() + 60 * 86_400_000) } },
    unconfirmed: { acknowledgements: { some: { status: { in: ["PENDING", "REJECTED"] } } } },
    trash: {},
  };
  const deleteScope = assetWhereFor(user, "delete");
  const base: Prisma.AssetWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const search: Prisma.AssetWhereInput = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { tag: { contains: q, mode: "insensitive" } },
          { serialNumber: { contains: q, mode: "insensitive" } },
          { hostname: { contains: q, mode: "insensitive" } },
          { user: { name: { contains: q, mode: "insensitive" } } },
        ],
      }
    : {};
  const where: Prisma.AssetWhereInput = { AND: [base, byView[view], search, type ? { product: { productTypeId: type } } : {}] };
  const [rows, total, types] = await Promise.all([
    db.asset.findMany({
      where,
      orderBy: [{ tag: "asc" }],
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        product: { include: { productType: { select: { name: true } } } },
        state: true,
        user: { select: { name: true } },
        site: { select: { name: true } },
        loans: { where: { returnedAt: null }, select: { dueAt: true } },
      },
    }),
    db.asset.count({ where }),
    db.productType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  const qs = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}), ...(type ? { type } : {}) });
    for (const [k, v] of Object.entries(patch)) p.set(k, String(v));
    return `?${p}`;
  };

  return (
    <div>
      <PageHeader
        title="Assets"
        description="Hardware and other things you own, who has them and where they are."
        actions={
          <>
            <ButtonLink href="/assets/software" variant="secondary">
              Software
            </ButtonLink>
            <ButtonLink href="/cmdb" variant="secondary">
              CMDB
            </ButtonLink>
            {can(user, "assets", "create") ? (
              <>
                <ButtonLink href="/assets/import" variant="secondary">
                  Import
                </ButtonLink>
                <ButtonLink href="/assets/new">New asset</ButtonLink>
              </>
            ) : null}
          </>
        }
      />
      <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Asset views">
        {(Object.keys(VIEWS) as View[])
          .filter((v) => v !== "trash" || deleteScope)
          .map((v) => (
            <Link
              key={v}
              href={`/assets${qs({ view: v, page: 1 })}`}
              className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {VIEWS[v]}
            </Link>
          ))}
      </nav>
      <form className="mb-4 flex flex-wrap gap-2">
        <input type="hidden" name="view" value={view} />
        <input name="q" defaultValue={q} placeholder="Name, tag, serial, host or person" aria-label="Search assets" className="w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        <select name="type" defaultValue={type} aria-label="Product type" className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
          <option value="">All types</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
      </form>
      <p className="mb-2 text-sm text-slate-500">
        {total} asset{total === 1 ? "" : "s"}
      </p>
      <Table head={["Tag", "Name", "Product", "State", "Assigned to", "Site", "Warranty"]} empty="No assets here.">
        {rows.map((a) => (
          <tr key={a.id}>
            <Td className="whitespace-nowrap text-slate-500">{a.tag}</Td>
            <Td>
              <Link href={`/assets/${a.id}`} className="font-medium text-indigo-700 hover:underline">
                {a.name}
              </Link>
              {a.loans.length ? (
                <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${a.loans[0].dueAt < now ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>On loan</span>
              ) : null}
            </Td>
            <Td>
              <div>{a.product.name}</div>
              <div className="text-xs text-slate-500">{a.product.productType.name}</div>
            </Td>
            <Td>
              <Badge color={a.state.color}>{a.state.name}</Badge>
            </Td>
            <Td>{a.user?.name ?? "—"}</Td>
            <Td>{a.site?.name ?? "—"}</Td>
            <Td className="whitespace-nowrap text-xs">{a.warrantyExpiry ? formatDateTime(a.warrantyExpiry).split(",")[0] : "—"}</Td>
          </tr>
        ))}
      </Table>
      {total > PAGE_SIZE ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 ? <Link href={`/assets${qs({ page: page - 1 })}`} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {page} of {Math.ceil(total / PAGE_SIZE)}
          </span>
          {page * PAGE_SIZE < total ? <Link href={`/assets${qs({ page: page + 1 })}`} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
