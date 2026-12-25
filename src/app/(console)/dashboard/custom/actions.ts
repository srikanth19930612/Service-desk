"use server";

// Phase 374: making, editing, sharing and deleting custom dashboards. Every action reads who may
// see or change a dashboard from src/lib/dashboards/custom.ts.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { DASHBOARDS, isDashboardKey } from "@/lib/dashboard-layout";
import { layoutFor } from "@/lib/dashboard-defaults";
import { dashboardFor } from "@/lib/dashboards/custom";
import { arrangedInstances, customIdOf, customKey, instancesFromLayout, MAX_NAME, MAX_REPORTS, MAX_WIDGETS, parseInstances, type Instance } from "@/lib/dashboards/instances";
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
  if (user.userType !== "TECHNICIAN") redirect("/dashboard");
  const name = nameOf(formData.get("name"));
  const from = String(formData.get("from") ?? "");
  if (!name) redirect(`/dashboard/custom/new?error=name${from ? `&from=${encodeURIComponent(from)}` : ""}`);
  let widgets: Instance[] = [];
  let description: string | null = null;
  let look = {};
  if (isDashboardKey(from)) {
    if (!dashboardScopes(user)[DASHBOARDS[from].module]) redirect("/dashboard");
    const row = await db.user.findUnique({ where: { id: user.id }, select: { dashboardLayout: true } });
    widgets = instancesFromLayout((await layoutFor(user, row?.dashboardLayout, from)).layout);
  } else if (customIdOf(from)) {
    const source = await dashboardFor(user, customIdOf(from)!);
    if (!source) redirect("/dashboard");
    widgets = source.widgets;
    description = source.description;
    look = { width: source.width, background: source.background };
  }
  const created = await db.dashboard.create({ data: { name, description, ownerId: user.id, widgets, ...look } });
  revalidatePath("/dashboard");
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
  if (!own) redirect("/dashboard");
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
  // Phase 390: "move:<widget id>" takes the widget, as edited, to another dashboard of the person's
  // own ("move_<widget id>"). Both dashboards change together, or neither does.
  const moving = op.startsWith("move:") && !error ? { widget: widgets.find((w) => w.id === op.slice(5)), to: String(formData.get(`move_${op.slice(5)}`) ?? "") } : null;
  let refusal: string | null = null;
  await db.$transaction(async (tx) => {
    let kept = widgets;
    if (moving) {
      const target = ID.test(moving.to) && moving.to !== id ? await tx.dashboard.findFirst({ where: { id: moving.to, ownerId: user.id }, select: { widgets: true } }) : null;
      refusal = !target || !moving.widget ? "move-target" : moveRefusal(target.widgets, moving.widget);
      if (refusal) return;
      await tx.dashboard.update({ where: { id: moving.to }, data: { widgets: parseInstances([...parseInstances(target!.widgets), moving.widget!]) } });
      kept = widgets.filter((w) => w.id !== moving.widget!.id);
    }
    await tx.dashboard.update({ where: { id }, data: { name, description, visibility, width, background, ...(keepStored ? {} : { widgets: kept }) } });
    await tx.dashboardShare.deleteMany({ where: { dashboardId: id } });
    await tx.dashboardShare.createMany({ data: [...people.map((p) => ({ dashboardId: id, userId: p.id })), ...groups.map((g) => ({ dashboardId: id, groupId: g.id }))] });
  });
  if (refusal) redirect(`/dashboard/custom/${id}?error=${refusal}`);
  revalidatePath("/dashboard");
  if (error) redirect(`/dashboard/custom/${id}?error=${error}`);
  if (op === "view") redirect(`/dashboard?dashboard=${customKey(id)}`);
  if (moving) redirect(`/dashboard/custom/${id}?saved=moved&to=${moving.to}`);
  redirect(`/dashboard/custom/${id}?saved=${op === "save" ? "1" : "widgets"}`);
}

/** Phase 390: why a widget cannot join a dashboard holding `stored` (full, or full of reports), or null. */
function moveRefusal(stored: unknown, widget: Instance): string | null {
  const before = parseInstances(stored);
  if (before.length >= MAX_WIDGETS) return "move-full";
  if (widget.kind === "report" && before.filter((w) => w.kind === "report").length >= MAX_REPORTS) return "move-reports-full";
  return null;
}

/**
 * Phase 391: the order and widths of the owner's dashboard, arranged on its page (JSON in `layout`,
 * by widget id). Everything else each widget has is kept; see `arrangedInstances`. Someone
 * else's dashboard is not changed; a layout left with no widget is not stored.
 */
export async function arrangeCustomDashboardAction(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const own = ID.test(id) ? await ownDashboard(user.id, id) : null;
  if (!own) redirect("/dashboard");
  const site = String(formData.get("site") ?? "");
  const group = String(formData.get("group") ?? "");
  const back = (extra: Record<string, string> = {}) =>
    `/dashboard?${new URLSearchParams({ dashboard: customKey(id), ...(ID.test(site) ? { site } : {}), ...(ID.test(group) ? { group } : {}), ...extra })}`;
  const known = new Set(String(formData.get("known") ?? "").split(",").filter((v) => v.length > 0));
  const saved = await db.$transaction(async (tx) => {
    const row = await tx.dashboard.findFirst({ where: { id, ownerId: user.id }, select: { widgets: true } });
    const widgets = row ? arrangedInstances(row.widgets, String(formData.get("layout") ?? ""), known) : null;
    if (widgets) await tx.dashboard.update({ where: { id }, data: { widgets } });
    return widgets !== null;
  });
  if (!saved) redirect(back({ arrange: "1", error: "empty" }));
  revalidatePath("/dashboard");
  redirect(back());
}

/** Deletes the owner's dashboard. */
export async function deleteDashboardAction(id: string) {
  const user = await requireUser();
  const own = ID.test(id) ? await ownDashboard(user.id, id) : null;
  if (!own) redirect("/dashboard");
  await db.dashboard.delete({ where: { id } });
  revalidatePath("/dashboard");
  redirect("/dashboard?deleted=dashboard");
}
