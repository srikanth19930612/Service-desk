"use server";

// Phase 374: making, editing, sharing and deleting custom dashboards. Every action reads who may
// see or change a dashboard from src/lib/dashboards/custom.ts.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { DASHBOARDS, isDashboardKey } from "@/lib/dashboard-layout";
import { layoutFor } from "@/lib/dashboard-defaults";
import { dashboardFor } from "@/lib/dashboards/custom";
import { customIdOf, customKey, instancesFromLayout, MAX_NAME, type Instance } from "@/lib/dashboards/instances";
import { widgetsFromForm } from "@/lib/dashboards/editor-form";
import { backgroundOf, widthOf } from "@/lib/dashboards/look";
import { reportAvailableTo } from "@/lib/dashboards/reports";
import { db } from "@/lib/db";
import { dashboardScopes } from "../../dashboard-nodes";

const VISIBILITIES = ["PRIVATE", "PUBLIC", "SHARED"] as const;
type Visibility = (typeof VISIBILITIES)[number];
const ID = /^[A-Za-z0-9_-]{1,40}$/;

const nameOf = (raw: FormDataEntryValue | null) => String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_NAME);

/**
 * Makes a private dashboard of the person's own, empty or copied from one they may see: a
 * built-in one as they see it now (their own layout or the standard one), or a custom one.
 * Shares are not copied. Opens it for editing.
 */
export async function createDashboardAction(formData: FormData) {
  const user = await requireUser();
  if (user.userType !== "TECHNICIAN") redirect("/");
  const name = nameOf(formData.get("name"));
  const from = String(formData.get("from") ?? "");
  if (!name) redirect(`/dashboard/custom/new?error=name${from ? `&from=${encodeURIComponent(from)}` : ""}`);
  let widgets: Instance[] = [];
  let description: string | null = null;
  let look = {};
  if (isDashboardKey(from)) {
    if (!dashboardScopes(user)[DASHBOARDS[from].module]) redirect("/");
    const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
    widgets = instancesFromLayout((await layoutFor(user, row?.dashboardLayout, from)).layout);
  } else if (customIdOf(from)) {
    const source = await dashboardFor(user, customIdOf(from)!);
    if (!source) redirect("/");
    widgets = source.widgets;
    description = source.description;
    look = { width: source.width, background: source.background };
  }
  const created = await db.dashboard.create({ data: { name, description, ownerId: user.id, widgets, ...look } });
  revalidatePath("/");
  redirect(`/dashboard/custom/${created.id}?saved=created`);
}

/** The owner's dashboard, or null for anyone else (and for one that does not exist). */
async function ownDashboard(userId: string, id: string) {
  return db.dashboard.findFirst({ where: { id, ownerId: userId }, select: { id: true, widgets: true } });
}

/**
 * Saves the owner's dashboard: name, description, who may see it (private, every technician, or
 * the technicians and technician groups chosen) and its widgets. Shares are kept only while the
 * dashboard is shared; people who are not technicians are left out.
 */
export async function saveDashboardAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const own = ID.test(id) ? await ownDashboard(user.id, id) : null;
  if (!own) redirect("/");
  const op = String(formData.get("op") ?? "save");
  const name = nameOf(formData.get("name"));
  const description = String(formData.get("description") ?? "").trim().slice(0, 500) || null;
  const raw = String(formData.get("visibility") ?? "PRIVATE");
  const visibility: Visibility = (VISIBILITIES as readonly string[]).includes(raw) ? (raw as Visibility) : "PRIVATE";
  // Phase 378: only the known widths and tints are kept.
  const width = widthOf(formData.get("width"));
  const background = backgroundOf(formData.get("background"));
  // Phase 380: a saved report is added only if the owner may open it.
  const refused = op === "add-report" && !(await reportAvailableTo(user, String(formData.get("add_report") ?? "")));
  // A link or note emptied in place keeps the dashboard's stored widgets (and says why).
  const read = widgetsFromForm((n) => formData.getAll(n).map(String), refused ? "save" : op);
  const { widgets, keepStored } = read;
  const error = read.error ?? (refused ? "report-unavailable" : undefined);
  if (!name) redirect(`/dashboard/custom/${id}?error=name`);

  const askedUsers = [...new Set(formData.getAll("share_user").map(String).filter((v) => ID.test(v)))];
  const askedGroups = [...new Set(formData.getAll("share_group").map(String).filter((v) => ID.test(v)))];
  const [people, groups] = visibility === "SHARED"
    ? await Promise.all([
        db.user.findMany({ where: { id: { in: askedUsers, not: user.id }, userType: "TECHNICIAN" }, select: { id: true } }),
        db.technicianGroup.findMany({ where: { id: { in: askedGroups } }, select: { id: true } }),
      ])
    : [[], []];
  await db.$transaction([
    db.dashboard.update({ where: { id }, data: { name, description, visibility, width, background, ...(keepStored ? {} : { widgets }) } }),
    db.dashboardShare.deleteMany({ where: { dashboardId: id } }),
    db.dashboardShare.createMany({ data: [...people.map((p) => ({ dashboardId: id, userId: p.id })), ...groups.map((g) => ({ dashboardId: id, groupId: g.id }))] }),
  ]);
  revalidatePath("/");
  if (error) redirect(`/dashboard/custom/${id}?error=${error}`);
  if (op === "view") redirect(`/?dashboard=${customKey(id)}`);
  redirect(`/dashboard/custom/${id}?saved=${op === "save" ? "1" : "widgets"}`);
}

/** Deletes the owner's dashboard. */
export async function deleteDashboardAction(id: string) {
  const user = await requireUser();
  const own = ID.test(id) ? await ownDashboard(user.id, id) : null;
  if (!own) redirect("/");
  await db.dashboard.delete({ where: { id } });
  revalidatePath("/");
  redirect("/?deleted=dashboard");
}
