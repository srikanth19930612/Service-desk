// The executed path of a change or release (Phase 143, the reference's "Highlight executed
// path"): the stages it has been in and the statuses it has had there, read back from its
// history. A record starts in its first stage on that stage's default status; moving to a stage
// (forward or sent back) puts it on that stage's default status, unless the move names the status
// it led to (Phase 404: a step of a change workflow).

export type PathEvent = { action: string; changes?: { field?: string; to?: unknown }[] };
export type ExecutedPath = { stages: Set<string>; statuses: Set<string> };

/** The key of a visited status in `ExecutedPath.statuses`. */
export const statusKey = (stage: string, status: string) => `${stage}\u0000${status}`;

export function executedPath(input: {
  stages: { key: string; label: string }[];
  /** Each stage's default status name. */
  defaults: Record<string, string | undefined>;
  /** History, oldest first: "<module>.status", "<module>.stage" and "<module>.sent_back" entries count. */
  events: PathEvent[];
  current: { stage: string; status: string };
}): ExecutedPath {
  const path: ExecutedPath = { stages: new Set(), statuses: new Set() };
  const visit = (stage: string, status: string | undefined) => {
    path.stages.add(stage);
    if (status) path.statuses.add(statusKey(stage, status));
  };
  const byLabel = new Map(input.stages.map((s) => [s.label, s.key]));
  let stage = input.stages[0]?.key;
  if (stage) visit(stage, input.defaults[stage]);
  for (const e of input.events) {
    const kind = e.action.slice(e.action.indexOf(".") + 1);
    if (kind === "status") {
      const to = e.changes?.find((c) => c.field === "statusId")?.to;
      if (stage && typeof to === "string") visit(stage, to);
    } else if (kind === "stage" || kind === "sent_back") {
      const to = e.changes?.find((c) => c.field === "stage")?.to;
      const key = typeof to === "string" ? byLabel.get(to) : undefined;
      const status = e.changes?.find((c) => c.field === "statusId")?.to;
      if (key) {
        stage = key;
        visit(stage, typeof status === "string" ? status : input.defaults[stage]);
      }
    }
  }
  visit(input.current.stage, input.current.status);
  return path;
}
