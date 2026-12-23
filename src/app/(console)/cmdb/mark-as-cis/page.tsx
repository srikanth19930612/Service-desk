// Phase 407: "Mark as CIs" from the CMDB list: the assets that are not in the CMDB yet, to tick and
// add with one CI type. Each gets a CI as "Add to CMDB" on an asset's page makes it: named after
// the asset, with the asset's user as owner and its site.
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ListScreen, listToolButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { MAX_CI_BULK } from "@/lib/cmdb/bulk";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";
import { markAssetsAsCisAction } from "../actions";

/** The form the ticked assets and the CI type belong to. */
const FORM = "mark-as-cis";
/** A page never holds more assets than one go may add. */
const PAGE_SIZE = Math.min(50, MAX_CI_BULK);

export default async function MarkAsCisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  // The same two rights "Add to CMDB" on an asset's page takes: adding CIs, and editing the asset.
  const scope = assetWhereFor(user, "edit");
  if (!scope || !can(user, "assets", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  const contains = { contains: q, mode: "insensitive" as const };
  // Only assets the person may edit, and only those with no CI: an asset has one at most.
  const where: Prisma.AssetWhereInput = {
    AND: [scope, { ci: { is: null } }, q ? { OR: [{ name: contains }, { tag: contains }, { hostname: contains }, { serialNumber: contains }] } : {}],
  };
  // Adding the last page's assets leaves the page before it as the last one.
  const total = await db.asset.count({ where });
  const page = Math.min(pageNumber(sp.page), Math.max(1, Math.ceil(total / PAGE_SIZE)));
  const [rows, types] = await Promise.all([
    db.asset.findMany({
      where,
      orderBy: [{ tag: "asc" }],
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      select: { id: true, tag: true, name: true, product: { select: { productType: { select: { name: true } } } }, site: { select: { name: true } }, user: { select: { name: true } } },
    }),
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const chosen = types.find((t) => t.id === type);
  const back = chosen ? `/cmdb?type=${encodeURIComponent(chosen.id)}` : "/cmdb";
  const hrefFor = (n: number) => {
    const p = new URLSearchParams({ ...(chosen ? { type: chosen.id } : {}), ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) });
    const s = p.toString();
    return s ? `/cmdb/mark-as-cis?${s}` : "/cmdb/mark-as-cis";
  };
  const ready = rows.length > 0 && types.length > 0;

  return (
    <ListScreen
      selector={<ViewSelector title="Mark as CIs" label="Mark as CIs" crumbs={[{ label: "CMDB", href: back }]} />}
      filter={<ToolbarSearch label="Search assets" value={q} keep={{ type: chosen?.id ?? "" }} />}
      toolbar={
        ready ? (
          <>
            {/* The label apart from its select, so the select is named by the label alone. */}
            <div className="flex items-center gap-2 text-[0.8125rem] font-medium text-sd-text">
              <label htmlFor="mark-ci-type">CI type</label>
              <select id="mark-ci-type" form={FORM} name="ciTypeId" defaultValue={chosen?.id ?? ""} className="h-8 rounded-[0.625rem] border border-sd-input bg-white px-2 text-[0.8125rem] text-sd-text">
                <option value="">— Choose —</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" form={FORM} className={listToolButton}>
              Mark as CIs
            </button>
          </>
        ) : null
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={hrefFor} />}
    >
      <p className="px-4 py-3 text-[0.8667rem] text-sd-muted md:px-6">
        Assets you may edit that are not in the CMDB yet. Tick the ones to add and choose their CI type: each gets a CI named after it, owned by the asset&apos;s user and at the asset&apos;s site.
      </p>
      {/* Outside the table, so its message stays when the last assets listed were added. */}
      <BulkForm id={FORM} action={markAssetsAsCisAction} />
      {ready ? (
        <>
          <Table flush head={[<SelectAll key="s" name="ids" form={FORM} label="Select all assets" />, "Asset tag", "Name", "Product type", "Site", "User"]}>
            {rows.map((a) => (
              <tr key={a.id}>
                <Td className="w-[1%]">
                  <input type="checkbox" form={FORM} name="ids" value={a.id} aria-label={`Select ${a.tag}`} className="h-4 w-4 accent-indigo-600" />
                </Td>
                <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref">{a.tag}</Td>
                <Td>
                  <Link href={`/assets/${a.id}`} className={rowTitleLink}>
                    {a.name}
                  </Link>
                </Td>
                <Td>{a.product.productType.name}</Td>
                <Td>{a.site?.name ?? "—"}</Td>
                <Td>{a.user?.name ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        </>
      ) : (
        <p className="px-4 pb-6 text-[0.875rem] text-sd-text md:px-6" role="status">
          {!types.length ? "There is no active CI type to give them (Setup > CMDB > CI types)." : q ? "No asset matches." : "Every asset you may edit is in the CMDB already."}
        </p>
      )}
    </ListScreen>
  );
}
