import { db } from "@/lib/db";
import { passwordFormat } from "@/lib/vault/import";
import { requireVault } from "@/lib/vault/session";

/** Phase 512: the Excel format for passwords, empty, with the sites this person may add passwords at. */
export async function GET() {
  const { siteIds } = await requireVault("edit");
  const sites = await db.site.findMany({ where: { isActive: true, ...(siteIds ? { id: { in: [...siteIds] } } : {}) }, orderBy: { name: "asc" }, select: { name: true } });
  return new Response(new Uint8Array(passwordFormat(sites.map((s) => s.name))), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="passwords-format.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
