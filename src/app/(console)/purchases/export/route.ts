// Phase 195: the purchase order list's Data Export (CSV), as a download. `data` picks the
// reference's choice ("all", "view" or "selected" with the ticked rows' `ids`); the rest of the
// address is the list's own (view or custom view, search, sort). Technicians only, as the list is.
import { getCurrentUser } from "@/lib/auth/session";
import { purchaseExportName } from "@/lib/purchases/export";
import { purchaseExportCsv } from "@/lib/purchases/export-data";
import { viewerTimeZone } from "@/lib/time";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.userType !== "TECHNICIAN") return new Response("Forbidden", { status: 403 });
  const url = new URL(request.url);
  const now = new Date();
  const csv = await purchaseExportCsv(user, Object.fromEntries(url.searchParams), url.searchParams.getAll("ids"), { now, zone: viewerTimeZone() });
  if (csv === null) return new Response("Forbidden", { status: 403 });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${purchaseExportName(now, viewerTimeZone())}"`,
      "Cache-Control": "no-store",
    },
  });
}
