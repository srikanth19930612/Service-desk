"use server";

// Following an announcement and its comments, from the console page and the portal page.
// `where` only ever narrows: people who are not technicians get the portal's rule anyway.
import { revalidatePath } from "next/cache";
import { addComment, CommentSchema, deleteComment, DiscussionError, editComment, setCommentShown, setFollowing } from "@/lib/announcement-discussion";
import type { Audience } from "@/lib/announcements";
import { audit } from "@/lib/audit";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, type FormState } from "@/lib/form";

const pathsFor = (id: string) => {
  revalidatePath(`/announcements/${id}`);
  revalidatePath(`/portal/announcements/${id}`);
  revalidatePath("/");
  revalidatePath("/announcements");
  revalidatePath("/portal/announcements");
  // Phase 351: the portal home's Announcements widget has the button too.
  revalidatePath("/portal");
};

const failed = (err: unknown): FormState => {
  if (err instanceof DiscussionError) return { error: err.message };
  throw err;
};

async function reader() {
  const user = await requireUser();
  return { user, mod: { canModerate: can(user, "admin.portal", "manage") } };
}

export async function followAnnouncementAction(id: string, where: Audience, follow: boolean): Promise<FormState> {
  const { user } = await reader();
  try {
    await setFollowing(id, user, where, follow);
  } catch (err) {
    return failed(err);
  }
  pathsFor(id);
  return { ok: true, message: follow ? "You are following this announcement." : "You no longer follow this announcement." };
}

export async function addAnnouncementCommentAction(id: string, where: Audience, parentId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const { user } = await reader();
  const parsed = parseForm(CommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await addComment(id, user, where, parsed.data, parentId);
  } catch (err) {
    return failed(err);
  }
  pathsFor(id);
  return { ok: true, message: parentId ? "Reply added." : "Comment added." };
}

export async function editAnnouncementCommentAction(commentId: string, where: Audience, _: FormState, formData: FormData): Promise<FormState> {
  const { user, mod } = await reader();
  const parsed = parseForm(CommentSchema, formData);
  if (!parsed.ok) return parsed.state;
  try {
    await editComment(commentId, user, where, mod, parsed.data);
  } catch (err) {
    return failed(err);
  }
  revalidatePath("/announcements/[id]", "page");
  revalidatePath("/portal/announcements/[id]", "page");
  return { ok: true, message: "Comment updated." };
}

export async function deleteAnnouncementCommentAction(commentId: string): Promise<FormState> {
  const { user, mod } = await reader();
  try {
    await deleteComment(commentId, user, mod);
  } catch (err) {
    return failed(err);
  }
  revalidatePath("/announcements/[id]", "page");
  revalidatePath("/portal/announcements/[id]", "page");
  revalidatePath("/announcements");
  return { ok: true, message: "Comment deleted." };
}

export async function commentShownAction(commentId: string, where: Audience, show: boolean): Promise<FormState> {
  const { user, mod } = await reader();
  try {
    await setCommentShown(commentId, user, where, mod, show);
  } catch (err) {
    return failed(err);
  }
  revalidatePath("/announcements/[id]", "page");
  revalidatePath("/portal/announcements/[id]", "page");
  return { ok: true, message: show ? "Requesters can see this comment." : "Only technicians can see this comment." };
}

/** The Home list's Delete, for people who manage announcements. */
export async function bulkDeleteAnnouncementsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!can(user, "admin.portal", "manage")) return { error: "Only people who manage announcements can delete them." };
  const ids = formData
    .getAll("ids")
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .slice(0, 200);
  if (ids.length === 0) return { error: "Tick the announcements first." };
  const { count } = await db.announcement.deleteMany({ where: { id: { in: ids } } });
  for (const id of ids) await audit({ actorId: user.id, action: "delete", entityType: "Announcement", entityId: id });
  revalidatePath("/announcements");
  revalidatePath("/admin/announcements");
  revalidatePath("/portal");
  return { ok: true, message: `${count} announcement${count === 1 ? "" : "s"} deleted.` };
}
