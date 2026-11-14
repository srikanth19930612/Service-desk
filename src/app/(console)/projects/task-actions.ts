"use server";

// Phase 182: the project Tasks tab's Close, Pick up, Assign owner, Assign milestone and Delete on
// the selected tasks (lib/projects/task-bulk.ts checks every task again).
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { bulkProjectTasks } from "@/lib/projects/task-bulk";
import { isTaskOp } from "@/lib/projects/task-list";

const text = (formData: FormData, k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());

export async function bulkTaskAction(projectId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = formData.get("op");
  if (!isTaskOp(op)) return { error: "Choose what to do with the selected tasks." };
  const value = op === "owner" ? text(formData, "newOwnerId") : op === "milestone" ? text(formData, "newMilestoneId") : null;
  const result = await bulkProjectTasks(user, projectId, formData.getAll("ids").map(String), op, value);
  if (result.error) return { error: result.error };
  revalidatePath(`/projects/${projectId}`);
  return { ok: true, message: result.message };
}
