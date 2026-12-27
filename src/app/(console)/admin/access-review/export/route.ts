import { FLAG_LABELS, KEY_FLAG_LABELS, signsInWith } from "@/lib/access/review";
import { accessKeys, accessRows } from "@/lib/access/review-data";
import { API_SCOPES, isScope } from "@/lib/api/keys";
import { can, getCurrentUser } from "@/lib/auth/session";
import { csvLine } from "@/lib/csv-out";
import { todayIso, viewerTimeZone } from "@/lib/time";

const file = (name: string, lines: string[]) =>
  new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${todayIso(viewerTimeZone())}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });

/**
 * Phase 417: the access review's list as CSV, for the reviewer's own records. Same access as the page.
 * Phase 430: `?list=keys` gives the API keys that work today instead. Only the start of a key is in it.
 */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.userType !== "TECHNICIAN" || !can(user, "admin.users", "manage")) return new Response("Forbidden", { status: 403 });
  if (new URL(request.url).searchParams.get("list") === "keys") {
    const lines = [csvLine(["Name", "Starts with", "Acts as", "May", "Made (UTC)", "Made by", "Last used (UTC)", "Ends (UTC)", "To look at"])];
    for (const k of await accessKeys()) {
      lines.push(
        csvLine([
          k.name,
          k.prefix,
          k.actsAs.name,
          k.scopes.map((s) => (isScope(s) ? API_SCOPES[s] : s)).join("; "),
          k.createdAt.toISOString(),
          k.madeBy ?? "",
          k.lastUsedAt ? k.lastUsedAt.toISOString() : "Never",
          k.expiresAt ? k.expiresAt.toISOString() : "No end date",
          k.flags.map((f) => KEY_FLAG_LABELS[f]).join("; "),
        ]),
      );
    }
    return file("access-review-api-keys", lines);
  }
  const rows = await accessRows();
  const lines = [csvLine(["Name", "Email", "Type", "Roles", "Setup rights", "Signs in with", "Two-factor", "Last sign-in (UTC)", "Created (UTC)", "To look at"])];
  for (const r of rows) {
    lines.push(
      csvLine([
        r.name,
        r.email,
        r.userType === "TECHNICIAN" ? "Technician" : "Requester",
        r.roles.join("; "),
        r.setupAreas.join("; "),
        signsInWith(r),
        r.twoFactor ? "On" : "Off",
        r.lastLoginAt ? r.lastLoginAt.toISOString() : "Never",
        r.createdAt.toISOString(),
        r.flags.map((f) => FLAG_LABELS[f]).join("; "),
      ]),
    );
  }
  return file("access-review", lines);
}