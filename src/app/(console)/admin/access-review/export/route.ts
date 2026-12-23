import { FLAG_LABELS, signsInWith } from "@/lib/access/review";
import { accessRows } from "@/lib/access/review-data";
import { can, getCurrentUser } from "@/lib/auth/session";
import { csvLine } from "@/lib/csv-out";

/** Phase 417: the access review's list as CSV, for the reviewer's own records. Same access as the page. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.userType !== "TECHNICIAN" || !can(user, "admin.users", "manage")) return new Response("Forbidden", { status: 403 });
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
  return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="access-review-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}