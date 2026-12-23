"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { clientIp } from "@/lib/auth/throttle";
import { acknowledgeNotice } from "@/lib/privacy/notice-data";

export type AckState = { error?: string } | undefined;

/** Phase 418: "I have read this notice", then on to the desk. */
export async function acknowledgePrivacyNotice(_: AckState, formData: FormData): Promise<AckState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (formData.get("read") !== "on") return { error: "Tick the box to say you have read the notice." };
  await acknowledgeNotice(user, clientIp((await headers()).get("x-forwarded-for")));
  redirect(user.userType === "TECHNICIAN" ? "/" : "/portal");
}