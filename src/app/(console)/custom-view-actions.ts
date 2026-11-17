"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { catalogueOf, customKindsOf, isViewModule, type ViewModule } from "@/lib/custom-view-fields";
import { CustomViewError, deleteCustomView, saveCustomView } from "@/lib/custom-views";
import { customViewKey } from "@/lib/favourite-views";
import { setFavouriteView } from "@/lib/favourite-views-store";
import type { FormState } from "@/lib/form";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { parseCriteria } from "@/lib/record-criteria";
import { releaseWhereFor } from "@/lib/releases/scope";

type User = Awaited<ReturnType<typeof requireUser>>;
/** Each list's own view scope: a list it misses is a type error, never another list's scope. */
const CAN_SEE: Record<ViewModule, (user: User) => boolean> = {
  changes: (user) => Boolean(changeWhereFor(user, "view")),
  releases: (user) => Boolean(releaseWhereFor(user, "view")),
  problems: (user) => Boolean(problemWhereFor(user, "view")),
  projects: (user) => Boolean(projectWhereFor(user, "view")),
  purchases: (user) => Boolean(purchaseWhereFor(user, "view")),
};

/** Only people who may see the list keep views of it. */
async function viewer(module: ViewModule) {
  const user = await requireUser();
  return CAN_SEE[module](user) ? user : null;
}

/**
 * The list's own settings that ride along to the saved view (layout, rows per page, order). A sort
 * may be an additional field's (`cf.<key>`, Phases 215-216), which keeps the order on saving.
 */
function keepOf(raw: FormDataEntryValue | null) {
  const from = new URLSearchParams(String(raw ?? ""));
  const out = new URLSearchParams();
  for (const k of ["layout", "size", "sort", "dir"]) {
    const v = from.get(k);
    if (v && /^(?:[a-zA-Z0-9]{1,20}|cf\.[a-z][a-z0-9_]{0,39})$/.test(v)) out.set(k, v);
  }
  return out;
}

/** Saves the builder's view (a new one, or the person's own `id`) and opens it. */
export async function saveCustomViewAction(module: ViewModule, id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  if (!isViewModule(module)) return { error: "That list has no views." };
  const user = await viewer(module);
  if (!user) return { error: "You cannot see this list." };
  const { criteria, dropped } = parseCriteria(String(formData.get("criteria") ?? ""), catalogueOf(module), await customKindsOf(module));
  if (dropped) return { error: "A condition is not complete. Check each column, operator and value." };
  let viewId: string;
  try {
    const v = await saveCustomView({ userId: user.id, module, id, name: String(formData.get("name") ?? ""), criteria, isPublic: formData.get("private") !== "on" });
    viewId = v.id;
  } catch (err) {
    if (err instanceof CustomViewError) return { error: err.message, ...(err.field ? { fieldErrors: { [err.field]: [err.message] } } : {}) };
    throw err;
  }
  revalidatePath(`/${module}`);
  const qs = keepOf(formData.get("keep"));
  qs.set("saved", viewId);
  redirect(`/${module}?${qs}`);
}

/** Deletes one of the person's own views and goes back to the list's first view. */
export async function deleteCustomViewAction(module: ViewModule, id: string): Promise<FormState> {
  if (!isViewModule(module)) return { error: "That list has no views." };
  const user = await requireUser();
  if (!(await deleteCustomView(user.id, module, id))) return { error: "That view is gone, or it is not yours." };
  // Phase 219: the owner's star goes with it; anyone else's star on a public view is only hidden.
  await setFavouriteView(user.id, module, customViewKey(id), false);
  revalidatePath(`/${module}`);
  redirect(`/${module}`);
}
