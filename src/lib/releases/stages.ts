// Fixed release stages and role fields. No database access.

export const RELEASE_STAGES = [
  { key: "submission", label: "Submission" },
  { key: "planning", label: "Planning" },
  { key: "development", label: "Development" },
  { key: "testing", label: "Testing" },
  { key: "uat", label: "UAT" },
  { key: "deployment", label: "Deployment" },
  { key: "training", label: "Training" },
  { key: "review", label: "Review" },
  { key: "closure", label: "Closure" },
] as const;
export const RELEASE_STAGE_KEYS: string[] = RELEASE_STAGES.map((s) => s.key);
export const RELEASE_STAGE_LABEL = Object.fromEntries(RELEASE_STAGES.map((s) => [s.key, s.label])) as Record<string, string>;
export const isReleaseStage = (s: string) => RELEASE_STAGE_KEYS.includes(s);

export const RELEASE_ROLES = [
  { key: "requester", field: "requesterId", label: "Requester" },
  { key: "manager", field: "managerId", label: "Release manager" },
  { key: "engineer", field: "engineerId", label: "Release engineer" },
  { key: "devHead", field: "devHeadId", label: "Development lead" },
  { key: "qaManager", field: "qaManagerId", label: "QA manager" },
  { key: "uatOwner", field: "uatOwnerId", label: "UAT owner" },
  { key: "reviewer", field: "reviewerId", label: "Reviewer" },
] as const;
export const RELEASE_NOTIFY_OPTIONS = RELEASE_ROLES.map((r) => ({ value: r.key, label: r.label }));
