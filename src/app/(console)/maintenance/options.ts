// Option lists for the maintenance schedule form.
import { appTimeZone } from "@/lib/time";
import { db } from "@/lib/db";

export async function loadMaintenanceOptions() {
  const [template, group, technician, priority, changeType, sites] = await Promise.all([
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.changeType.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.site.findMany({ select: { timeZone: true } }),
  ]);
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return {
    template: opt(template),
    group: opt(group),
    technician: opt(technician),
    priority: opt(priority),
    changeType: opt(changeType),
    zones: [...new Set([...sites.map((s) => s.timeZone), appTimeZone(), "UTC"])],
  };
}
