// What a reply does to a request: reopen it, move it out of On Hold, stay on it as a
// conversation, or raise a new request linked to it. Pure, so every channel (email,
// portal, console) and the portal's "your reply reopens this" notice follow one rule, and it
// can be tested without a database. The options follow the reference's Request Settings.

export type ReplySettings = {
  /** On hold: the status a reply moves it to (null = it stays), from these statuses (empty = any on-hold one). */
  onHoldReplyStatus?: string | null;
  onHoldReplyStatusIds?: string[];
  /** On hold: a technician's email reply moves it too. */
  onHoldTechnicianReply?: boolean;
  /** Completed statuses the reopen mode covers (empty = any completed status but Canceled). */
  reopenFromStatusIds: string[];
  reopenMode?: "ALWAYS" | "WITHIN_DAYS" | "CONVERSATION" | "NEW_REQUEST";
  /** Phase 439: how long after the closing a reply still reopens the request, in hours. */
  reopenWithinHours: number;
  reopenStatus?: string;
  /** The other completed statuses: reopen, or keep the reply quietly on the request. */
  reopenOtherMode?: "REOPEN" | "CONVERSATION";
  reopenOtherStatus?: string;
  /** A technician's email reply to a completed request reopens it as a requester's would. */
  technicianEmailReopen?: boolean;
};

// Required on purpose: a caller passing a partial request would otherwise read "not on hold".
type ReplyRequest = {
  statusId: string;
  status: { statusType: string; systemKey: string | null; stopTimer: boolean | null };
  closedAt: Date | null;
  resolvedAt: Date | null;
  updatedAt: Date;
  editorWaitingSince: Date | null;
};

export type ReplyOutcome =
  /** Move the request to this status (reopen, or out of On Hold). */
  | { action: "MOVE"; statusKey: string; reopen: boolean }
  /** Keep the reply on the request as it is; `notify` says whether the technician hears of it. */
  | { action: "KEEP"; notify: boolean }
  /** Raise a new request linked to this one instead (see ./follow-up, which checks it may). */
  | { action: "NEW_REQUEST" };

export function replyOutcome(
  request: ReplyRequest,
  settings: ReplySettings,
  who: { by: "REQUESTER" | "TECHNICIAN"; byEmail: boolean },
  now = new Date(),
): ReplyOutcome {
  const keep: ReplyOutcome = { action: "KEEP", notify: true };
  // Technicians reply in the console without moving the request; by email only when allowed.
  const technician = who.by === "TECHNICIAN";
  if (request.status.statusType !== "COMPLETED") {
    const onHold = Boolean(request.status.stopTimer) && !request.editorWaitingSince;
    const picked = !settings.onHoldReplyStatusIds?.length || settings.onHoldReplyStatusIds.includes(request.statusId);
    const allowed = !technician || (who.byEmail && settings.onHoldTechnicianReply);
    return onHold && settings.onHoldReplyStatus && picked && allowed ? { action: "MOVE", statusKey: settings.onHoldReplyStatus, reopen: false } : keep;
  }
  if (technician && !(who.byEmail && settings.technicianEmailReopen)) return keep;
  const listed = settings.reopenFromStatusIds.length ? settings.reopenFromStatusIds.includes(request.statusId) : request.status.systemKey !== "canceled";
  const reopenTo = (statusKey: string): ReplyOutcome => ({ action: "MOVE", statusKey, reopen: true });
  if (!listed) return (settings.reopenOtherMode ?? "CONVERSATION") === "REOPEN" ? reopenTo(settings.reopenOtherStatus ?? "open") : { action: "KEEP", notify: false };
  // A technician never raises a new request; their reply stays on this one.
  const fresh: ReplyOutcome = technician ? keep : { action: "NEW_REQUEST" };
  switch (settings.reopenMode ?? "WITHIN_DAYS") {
    case "ALWAYS":
      return reopenTo(settings.reopenStatus ?? "open");
    case "CONVERSATION":
      return keep;
    case "NEW_REQUEST":
      return fresh;
    case "WITHIN_DAYS":
      return withinReopenWindow(request, settings, now) ? reopenTo(settings.reopenStatus ?? "open") : fresh;
  }
}

/**
 * Phase 439: the window starts when the request is closed. A request that is resolved but not closed
 * is still waiting for the requester to confirm, so their reply reopens it however late it comes. A
 * completed status of the desk's own that never set a closing time counts from the resolution.
 */
export function withinReopenWindow(request: Pick<ReplyRequest, "status" | "closedAt" | "resolvedAt" | "updatedAt">, settings: Pick<ReplySettings, "reopenWithinHours">, now = new Date()): boolean {
  if (request.status.systemKey === "resolved") return true;
  const completedAt = request.closedAt ?? request.resolvedAt ?? request.updatedAt;
  return now.getTime() - completedAt.getTime() <= settings.reopenWithinHours * 3_600_000;
}

/** The reopen window in words: "24 hours", "2 days", "36 hours". */
export function reopenWindowText(hours: number): string {
  if (hours >= 48 && hours % 24 === 0) return `${hours / 24} days`;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

/** Whether a requester's reply reopens a completed request (the portal says so before they write). */
export function reopensOnReply(request: ReplyRequest, settings: ReplySettings, now = new Date()): boolean {
  if (request.status.statusType !== "COMPLETED") return false;
  const outcome = replyOutcome(request, settings, { by: "REQUESTER", byEmail: false }, now);
  return outcome.action === "MOVE" && outcome.reopen;
}
