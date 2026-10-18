// Removes what prisma/seed-sample.ts loaded (Setup > "Remove sample data").
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

/** Models in the order their rows can go (links and children cascade from their owners). */
const ORDER = ["request", "problem", "change", "release", "project", "purchaseOrder", "contract", "softwareLicense", "ci", "asset", "announcement"] as const;

export async function removeSampleData() {
  const setting = await getSetting("sampleData");
  if (!setting.loadedAt) return { removed: 0, deactivated: 0 };
  let removed = 0;
  for (const model of ORDER) {
    const list = setting.ids[model] ?? [];
    if (!list.length) continue;
    const where = { id: { in: list } };
    const r =
      model === "request" ? await db.request.deleteMany({ where })
      : model === "problem" ? await db.problem.deleteMany({ where })
      : model === "change" ? await db.change.deleteMany({ where })
      : model === "release" ? await db.release.deleteMany({ where })
      : model === "project" ? await db.project.deleteMany({ where })
      : model === "purchaseOrder" ? await db.purchaseOrder.deleteMany({ where })
      : model === "contract" ? await db.contract.deleteMany({ where })
      : model === "softwareLicense" ? await db.softwareLicense.deleteMany({ where })
      : model === "ci" ? await db.ci.deleteMany({ where })
      : model === "asset" ? await db.asset.deleteMany({ where })
      : await db.announcement.deleteMany({ where });
    removed += r.count;
  }
  // People: deleted when nothing else refers to them any more, otherwise deactivated.
  let deactivated = 0;
  for (const id of setting.ids.user ?? []) {
    try {
      await db.user.delete({ where: { id } });
      removed++;
    } catch {
      await db.user.update({ where: { id }, data: { isActive: false, loginEnabled: false } });
      deactivated++;
    }
  }
  await saveSetting("sampleData", { loadedAt: null, ids: {} });
  return { removed, deactivated };
}
