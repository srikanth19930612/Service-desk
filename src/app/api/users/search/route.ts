import type { Prisma } from "@/generated/prisma/client";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/** Requester lookup for technician forms: active users matching name or email (max 20). */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.userType !== "TECHNICIAN") return Response.json([], { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return Response.json([]);
  const where: Prisma.UserWhereInput = {
    isActive: true,
    OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }],
  };
  const users = await db.user.findMany({
    where,
    orderBy: { name: "asc" },
    take: 20,
    select: { id: true, name: true, email: true, department: { select: { name: true } } },
  });
  return Response.json(users.map((u) => ({ id: u.id, name: u.name, email: u.email, department: u.department?.name ?? null })), {
    headers: { "Cache-Control": "no-store" },
  });
}
