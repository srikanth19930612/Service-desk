// Phase 359: each person's accessibility options, on their own user record. Server only.
import { Prisma } from "@/generated/prisma/client";
import { accessibilityFromForm, accessibilityToStore, parseAccessibility, type Accessibility } from "@/lib/accessibility";
import { db } from "@/lib/db";

/** The person's accessibility options; all off when they never chose, or when the stored value is broken. */
export async function accessibilityFor(userId: string): Promise<Accessibility> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { accessibility: true } });
  return parseAccessibility(user?.accessibility);
}

/**
 * Saves what the My account form posted, on this person's row and no other. The message duration is
 * taken from the form for technicians only (no requester page has a self-closing message); anybody
 * else keeps the one they have. Returns what is now in force.
 */
export async function saveAccessibilityForm(person: { id: string; userType: string }, form: FormData): Promise<Accessibility> {
  return db.$transaction(async (tx) => {
    // The same row lock as the other per-person settings, so two saves do not mix.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${person.id} FOR NO KEY UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { id: person.id }, select: { accessibility: true } });
    const next = accessibilityFromForm(form, parseAccessibility(user.accessibility), person.userType === "TECHNICIAN");
    await tx.user.update({ where: { id: person.id }, data: { accessibility: accessibilityToStore(next) ?? Prisma.DbNull } });
    return next;
  });
}
