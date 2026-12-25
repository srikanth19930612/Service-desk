"use server";

import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { RequestPreview } from "./request-preview";

export type Peek = { id: string; ref: string; subject: string; /** Unassigned, open, and the person may assign it. */ pickUp: boolean; body: ReactNode };

/** Phase 436: one request for the panel that slides over the list, or null when the person may not see it. */
export async function peekRequestAction(number: number): Promise<Peek | null> {
  const user = await requireUser();
  const scope = requestWhereFor(user, "view");
  if (user.userType !== "TECHNICIAN" || !scope || !Number.isInteger(number)) return null;
  const [request, settings] = await Promise.all([
    db.request.findFirst({ where: { AND: [scope, { number }] }, select: { id: true, number: true, kind: true, subject: true, technicianId: true, status: { select: { statusType: true } } } }),
    getSetting("requests"),
  ]);
  if (!request) return null;
  const assignable = !request.technicianId && request.status.statusType === "IN_PROGRESS" ? oneRequestWhere(user, "assign", request.id) : null;
  return {
    id: request.id,
    ref: formatRef(request, settings),
    subject: request.subject,
    pickUp: Boolean(assignable && (await db.request.count({ where: assignable }))),
    body: <RequestPreview number={request.number} user={user} prefixes={settings} bare />,
  };
}
