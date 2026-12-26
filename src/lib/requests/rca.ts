// Phase 450: a request that needs a root cause analysis (RCA) report cannot be closed without one
// (Setup > Closure rules). The report is a file of the request marked as such, so a picture the
// customer sent never passes for it. It is the desk's own: requesters do not see it on the portal.
// The rule holds for automatic closing too. Cancelled, merged and rejected requests need none.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { checkFiles, removeFiles, saveFiles } from "@/lib/storage";
import { recordHistory } from "./history";

type Tx = Prisma.TransactionClient | typeof db;

/** What marks a request's file as its RCA report (Attachment.slot). */
export const RCA_SLOT = "rca";
export const RCA_NEEDED = "Upload the RCA report before closing.";
/** What a requester reads who confirms the fix before the report is there. */
export const RCA_REQUESTER = "Thank you. Our team still has to add its report on the cause; the request closes after that. You do not need to do anything.";

type RcaRequest = { id: string; kind: string; mergedIntoId: string | null; approvalStatus: string };

/** Whether the closure rules ask for a report on this request, there or not. */
export async function rcaAsked(tx: Tx, request: Omit<RcaRequest, "id">) {
  const { rca } = (await getSetting("closureRules", tx)).request;
  if (rca === "NONE" || (rca === "INCIDENT" && request.kind !== "INCIDENT")) return false;
  return !request.mergedIntoId && request.approvalStatus !== "REJECTED";
}

/** Whether closing this request has to wait for its report. */
export async function rcaMissing(tx: Tx, request: RcaRequest) {
  return (await rcaAsked(tx, request)) && (await tx.attachment.count({ where: { requestId: request.id, commentId: null, slot: RCA_SLOT } })) === 0;
}

/** The requests automatic closing may take: not those still waiting for their report. */
export async function rcaClosable(tx: Tx): Promise<Prisma.RequestWhereInput> {
  const { rca } = (await getSetting("closureRules", tx)).request;
  if (rca === "NONE") return {};
  return {
    OR: [
      { attachments: { some: { commentId: null, slot: RCA_SLOT } } },
      { mergedIntoId: { not: null } },
      { approvalStatus: "REJECTED" },
      ...(rca === "INCIDENT" ? [{ kind: "SERVICE_REQUEST" as const }] : []),
    ],
  };
}

/** Keeps uploaded files as the request's RCA report. The caller has checked the person may edit it. */
export async function addRcaReport(requestId: string, files: File[], actor: { id: string }): Promise<{ ok: true; names: string[] } | { error: string }> {
  if (!files.length) return { error: "Choose the RCA report." };
  const problem = await checkFiles(files);
  if (problem) return { error: problem };
  const stored = await saveFiles(files);
  try {
    await db.$transaction(async (tx) => {
      await tx.attachment.createMany({ data: stored.map((f) => ({ ...f, requestId, uploadedById: actor.id, slot: RCA_SLOT })) });
      await recordHistory(tx, requestId, { id: actor.id, type: "user" }, "request.rca_added", { files: stored.map((f) => f.fileName) });
    });
  } catch (err) {
    await removeFiles(stored);
    throw err;
  }
  return { ok: true, names: stored.map((f) => f.fileName) };
}
