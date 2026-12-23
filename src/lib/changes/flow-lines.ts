// Phase 404: a change workflow's conditions and steps written out, for the workflow view of a
// change and for Setup > Change workflows.
import { db } from "@/lib/db";
import { describeFlow, FLOW_ROLE_KEYS, type ChangeFlow } from "./flow";
import { CHANGE_ROLES } from "./stages";

/** The change roles an approval step can ask: the built-in ones and the active custom ones. */
export async function flowRoleOptions() {
  const custom = await db.stageRole.findMany({ where: { module: "CHANGE", isActive: true, systemKey: null }, orderBy: { name: "asc" }, select: { key: true, name: true } });
  return [...CHANGE_ROLES.filter((r) => FLOW_ROLE_KEYS.includes(r.key)).map((r) => ({ value: r.key as string, label: r.label as string })), ...custom.map((r) => ({ value: r.key, label: r.name }))];
}

/** Every change status, in the order Setup shows them, for a flow's lines and forms. */
export const flowStatuses = () => db.stageStatus.findMany({ where: { module: "CHANGE" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, stage: true, name: true, systemKey: true, isSystem: true, listedOnly: true, isActive: true } });

export async function flowLines(flow: ChangeFlow, stages: string[]) {
  const [statuses, roles] = await Promise.all([flowStatuses(), flowRoleOptions()]);
  return describeFlow(flow, stages, statuses, Object.fromEntries(roles.map((r) => [r.value, r.label])));
}
