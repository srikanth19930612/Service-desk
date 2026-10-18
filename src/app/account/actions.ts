"use server";

import * as z from "zod";
import { audit } from "@/lib/audit";
import { hashPassword, PasswordSchema, verifyPassword } from "@/lib/auth/password";
import { hashToken, requireUser, SESSION_COOKIE } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { accentOf, themeOf } from "@/lib/appearance";
import type { FormState } from "@/lib/form";

export type ChangePasswordState =
  | { ok?: boolean; error?: string; fieldErrors?: Record<string, string[]> }
  | undefined;

const ChangeSchema = z
  .object({ current: z.string().min(1), password: PasswordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "Passwords do not match." });

export async function changePassword(_: ChangePasswordState, formData: FormData): Promise<ChangePasswordState> {
  const me = await requireUser();
  const parsed = ChangeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const user = await db.user.findUniqueOrThrow({ where: { id: me.id } });
  if (!user.passwordHash || !(await verifyPassword(parsed.data.current, user.passwordHash))) {
    return { fieldErrors: { current: ["Current password is incorrect."] } };
  }
  const passwordHash = await hashPassword(parsed.data.password);
  const currentToken = (await cookies()).get(SESSION_COOKIE)?.value;
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: me.id }, data: { passwordHash } });
    // Keep this session, sign out all others.
    await tx.session.deleteMany({
      where: { userId: me.id, NOT: currentToken ? { tokenHash: hashToken(currentToken) } : undefined },
    });
    await audit({ actorId: me.id, action: "password.changed", entityType: "User", entityId: me.id }, tx);
  });
  return { ok: true };
}

export async function saveAppearance(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireUser();
  await db.user.update({ where: { id: me.id }, data: { uiTheme: themeOf(formData.get("uiTheme")), uiAccent: accentOf(formData.get("uiAccent")) } });
  // The whole app re-renders with the new look.
  revalidatePath("/", "layout");
  return { ok: true, message: "Appearance saved." };
}
