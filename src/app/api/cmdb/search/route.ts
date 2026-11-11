import { getCurrentUser } from "@/lib/auth/session";
import { ciWhereFor, LINKABLE_CI } from "@/lib/cmdb/service";
import { db } from "@/lib/db";

/**
 * CI lookup for pickers: CIs the person can see whose name holds `q` (max 20). With
 * `linkable=1`, only CIs that may get new relationships (not at end of life).
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.userType !== "TECHNICIAN") return Response.json([], { status: 401 });
  const scope = ciWhereFor(user, "view");
  if (!scope) return Response.json([], { status: 403 });
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 1) return Response.json([]);
  const cis = await db.ci.findMany({
    where: { AND: [scope, params.get("linkable") === "1" ? LINKABLE_CI : {}, { name: { contains: q, mode: "insensitive" } }] },
    orderBy: { name: "asc" },
    take: 20,
    select: { id: true, name: true, ciType: { select: { name: true } } },
  });
  return Response.json(
    cis.map((c) => ({ id: c.id, name: c.name, type: c.ciType.name })),
    { headers: { "Cache-Control": "no-store" } },
  );
}
