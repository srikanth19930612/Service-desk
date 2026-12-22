// Phase 399: a request's requester escalations, read back from its history (the audit log), for
// the portal's Escalation tab: each one with who raised it, why, who it went to, and when and how
// it ended (marked handled with a note, or the request completed). Pure: the page and tests share it.

export type EscalationEntry = {
  action: string;
  actorType: string;
  actorId: string | null;
  actor: { name: string } | null;
  createdAt: Date;
  changes: unknown;
};

export type EscalationRecord = {
  raisedAt: Date;
  raisedBy: string;
  reason: string;
  to: string;
  handledAt: Date | null;
  handledBy: string | null;
  note: string | null;
};

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The escalations, newest first; the newest may still be open (handledAt null). */
export function escalationRecords(entries: EscalationEntry[], viewerId: string): EscalationRecord[] {
  const who = (e: EscalationEntry) => (e.actorType === "system" ? "Service desk" : e.actorId === viewerId ? "you" : (e.actor?.name ?? "Service desk"));
  const out: EscalationRecord[] = [];
  for (const e of [...entries].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const data = (e.changes && typeof e.changes === "object" ? e.changes : {}) as Record<string, unknown>;
    if (e.action === "request.escalated") {
      out.push({ raisedAt: e.createdAt, raisedBy: who(e), reason: text(data.reason), to: text(data.to), handledAt: null, handledBy: null, note: null });
    } else if (e.action === "request.escalation_handled") {
      const open = out.at(-1);
      if (open && !open.handledAt) Object.assign(open, { handledAt: e.createdAt, handledBy: who(e), note: text(data.note) || null });
    }
  }
  return out.reverse();
}
