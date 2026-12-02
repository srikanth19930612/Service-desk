"use server";

// Phase 185: the project Members tab's Delete, Assign Project Role and Assign User Status on the
// selected members (lib/projects/members.ts checks the person and every member again).
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import type { FormState } from "@/lib/form";
import { isMemberOp } from "@/lib/projects/member-list";
import { bulkMembers, handOverWork } from "@/lib/projects/members";

const text = (formData: FormData, k: string) => (String(formData.get(k) ?? "").trim() === "" ? null : String(formData.get(k)).trim());

export async function bulkMemberAction(projectId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = formData.get("op");
  const ids = formData.getAll("ids").map(String);
  // Phase 323: Hand over work gives the selected members' open tasks and milestones to someone else.
  if (op === "handover") {
    const handed = await handOverWork(user, projectId, ids, text(formData, "newOwner"));
    if (handed.error) return { error: handed.error };
    revalidatePath(`/projects/${projectId}`, "layout");
    return { ok: true, message: handed.message };
  }
  if (!isMemberOp(op)) return { error: "Choose what to do with the selected members." };
  const value = op === "role" ? text(formData, "newRoleId") : op === "status" ? text(formData, "newStatus") : null;
  const result = await bulkMembers(user, projectId, ids, op, value);
  if (result.error) return { error: result.error };
  // The layout too: the task and milestone pages under the project offer the owners.
  revalidatePath(`/projects/${projectId}`, "layout");
  return { ok: true, message: result.message };
}
