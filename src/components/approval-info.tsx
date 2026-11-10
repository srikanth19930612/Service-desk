import { formatDateTime } from "@/lib/time";

/** Need more info on a request approval: the question asked of the requester and the answer. */
export function ApprovalInfo({
  approval,
  waiting,
  timeZone,
}: {
  approval: { infoQuestion: string | null; infoRequestedAt: Date | null; infoAnswer: string | null; infoAnsweredAt: Date | null };
  /** The approval can still be decided, so an open question still waits for its answer. */
  waiting: boolean;
  timeZone?: string;
}) {
  if (!approval.infoRequestedAt) return null;
  return (
    <div data-approval-info className="mt-1 space-y-1 rounded bg-amber-50 px-2 py-1.5 text-[0.8667rem] text-amber-900">
      <div>
        <span className="font-medium">Asked the requester</span> <span className="text-amber-700">({formatDateTime(approval.infoRequestedAt, timeZone)})</span>:{" "}
        <span className="whitespace-pre-wrap">{approval.infoQuestion}</span>
      </div>
      {approval.infoAnsweredAt ? (
        <div>
          <span className="font-medium">Answer</span> <span className="text-amber-700">({formatDateTime(approval.infoAnsweredAt, timeZone)})</span>:{" "}
          <span className="whitespace-pre-wrap">{approval.infoAnswer}</span>
        </div>
      ) : waiting ? (
        <div className="text-amber-700">Waiting for the requester&apos;s answer.</div>
      ) : (
        <div className="text-amber-700">Not answered.</div>
      )}
    </div>
  );
}
