import { can, getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { readStoredFile } from "@/lib/storage";

const TYPES: Record<string, string> = {
  csv: "text/csv; charset=utf-8",
  zip: "application/zip",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** An export's file, for people who manage data (as the page). Always a download. */
export async function GET(_: Request, ctx: RouteContext<"/admin/export-data/[id]/file">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!can(user, "admin.data", "manage")) return new Response("Forbidden", { status: 403 });
  const { id } = await ctx.params;
  const job = await db.dataExport.findUnique({ where: { id } });
  if (!job?.storageKey || !job.fileName) return new Response("Not found", { status: 404 });
  let data: Buffer;
  try {
    data = await readStoredFile(job.storageKey);
  } catch {
    return new Response("File missing", { status: 410 });
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": TYPES[job.fileName.split(".").pop() ?? ""] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${job.fileName.replace(/[^\w.-]/g, "_")}"`,
      "Content-Length": String(data.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
