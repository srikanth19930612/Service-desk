import { getCurrentUser } from "@/lib/auth/session";
import { businessViewWhereFor, viewGraphFor } from "@/lib/cmdb/business-views";
import { csvLine } from "@/lib/csv-out";
import { db } from "@/lib/db";

/**
 * The saved business view as CSV: one row per relationship drawn (from CI, relationship,
 * to CI), and a row for each CI drawn without one. Same access as the view.
 */
export async function GET(_request: Request, ctx: RouteContext<"/cmdb/business-views/[id]/export">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const where = businessViewWhereFor(user);
  const view = where ? await db.businessView.findFirst({ where: { AND: [where, { id }] } }) : null;
  if (!view) return new Response("Not found", { status: 404 });
  const { graph, cis } = await viewGraphFor(user, view);
  const byId = new Map(cis.map((c) => [c.id, c]));
  const lines = [csvLine(["From CI", "From CI type", "Relationship", "To CI", "To CI type"])];
  const linked = new Set<string>();
  const rows = graph.edges
    .map((e) => ({ from: byId.get(e.fromId), to: byId.get(e.toId), label: e.label }))
    .filter((r) => r.from && r.to)
    .sort((a, b) => a.from!.name.localeCompare(b.from!.name) || a.label.localeCompare(b.label) || a.to!.name.localeCompare(b.to!.name));
  for (const r of rows) {
    linked.add(r.from!.id).add(r.to!.id);
    lines.push(csvLine([r.from!.name, r.from!.type, r.label, r.to!.name, r.to!.type]));
  }
  for (const id of graph.nodes) {
    const c = byId.get(id);
    if (c && !linked.has(id)) lines.push(csvLine([c.name, c.type, "", "", ""]));
  }
  const slug = view.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "business-view";
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
