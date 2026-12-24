import { headers } from "next/headers";
import { clientIp } from "@/lib/auth/client-ip";
import { can, getCurrentUser } from "@/lib/auth/session";
import { buildEvidencePack, EVIDENCE_RIGHTS, EvidenceError, evidencePeriod } from "@/lib/evidence/pack";
import { appTimeZone } from "@/lib/time";

/**
 * Phase 433: the evidence pack for a period, as a ZIP, made now and not kept. Same access as its
 * page: both Setup rights it draws on. Making one is written to the audit log with its SHA-256.
 * A POST from the desk's own page only: a link on another site must not be able to make a
 * signed-in administrator's browser build a pack and leave an audit entry in their name.
 */
export async function POST(request: Request) {
  const site = (await headers()).get("sec-fetch-site");
  if (site && site !== "same-origin") return new Response("Forbidden", { status: 403 });
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.userType !== "TECHNICIAN" || !EVIDENCE_RIGHTS.every((right) => can(user, right, "manage"))) return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const field = (name: string) => {
    const v = form?.get(name);
    return typeof v === "string" ? v : null;
  };
  let period;
  try {
    period = evidencePeriod({ from: field("from"), to: field("to") }, appTimeZone());
  } catch (err) {
    if (err instanceof EvidenceError) return new Response(err.message, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    throw err;
  }
  const pack = await buildEvidencePack({ id: user.id, name: user.name }, period, new Date(), clientIp((await headers()).get("x-forwarded-for")));
  return new Response(Buffer.from(pack.data), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${pack.fileName}"`,
      "Content-Length": String(pack.data.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
