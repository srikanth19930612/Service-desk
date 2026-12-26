// Phase 394: the audit log's codes in plain words, for the page only. The stored entry, the filters'
// values and the CSV export keep the codes, which the tests of older entries and people's saved links
// rely on. A code without words of its own here is written out from its parts.

const OPERATIONS: Record<string, string> = {
  anonymize: "Personal details erased",
  broadcast: "Message sent to everyone",
  create: "Created",
  delete: "Deleted",
  import: "Imported",
  login: "Signed in",
  "login.code_asked": "Asked for a sign-in code",
  "login.entra": "Signed in with Microsoft",
  "login.entra_failed": "Microsoft sign-in failed",
  "login.entra_refused": "Microsoft sign-in refused",
  "login.failed": "Sign-in failed",
  "login.held_back": "Sign-in held back",
  "login.locked": "Sign-in locked",
  "login.password_refused": "Password sign-in refused",
  "comment.note": "Note added",
  "comment.note_edited": "Note edited",
  "comment.reply": "Reply sent",
  "comment.requester_message": "Message from the requester",
  "asset.trashed": "Asset moved to the trash",
  "request.trashed": "Request moved to the trash",
  "request.escalated": "Request escalated by the requester",
  "request.escalation_handled": "Request escalation handled",
  "request.escalated_by_technician": "Request escalated by a technician",
  "request.escalation_passed": "Request escalation passed to the next manager",
  "request.rca_added": "RCA report uploaded",
  "email.undelivered": "Email did not arrive",
  "request.technician_escalation_handled": "Technician escalation handled",
  "solution.trashed": "Solution moved to the trash",
  "project.milestone_trashed": "Project milestone moved to the trash",
  "purchase.submitted": "Purchase sent for approval",
  "two_factor.enabled": "Two-step sign-in turned on",
  "two_factor.disabled": "Two-step sign-in turned off",
  "two_factor.reset": "Two-step sign-in reset",
  "two_factor.code_failed": "Wrong two-step code",
  "two_factor.codes_replaced": "Recovery codes replaced",
  "two_factor.recovery_used": "Recovery code used",
  update: "Changed",
};

const RECORDS: Record<string, string> = {
  Ci: "CI",
  OrgRole: "Organisation role",
  PurchaseOrder: "Purchase order",
  RecordField: "Additional field",
  SoftwareLicense: "Software licence",
  User: "Person",
};

const SHORT: Record<string, string> = { ci: "CI", cab: "CAB", sla: "SLA", po: "purchase order", entra: "Microsoft", id: "ID", license: "licence" };

/** "businessView" or "stage_approved" as words: "business view", "stage approved". */
const words = (code: string) =>
  code
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_]+/)
    .map((w) => SHORT[w.toLowerCase()] ?? w.toLowerCase())
    .join(" ");
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What was done, in words: "contract.created" is "Contract created". */
export const operationLabel = (action: string) => OPERATIONS[action] ?? sentence(action.split(".").map(words).join(" "));

/** What it was done to: "Setting.mailServers" is "Settings: mail servers". */
export function recordTypeLabel(type: string): string {
  if (RECORDS[type]) return RECORDS[type];
  const [head, ...rest] = type.split(".");
  if (rest.length && head === "Setting") return `Settings: ${words(rest.join(" "))}`;
  if (rest.length && head === "lookup") return `List: ${words(rest.join(" "))}`;
  return sentence(words(type.replace(/\./g, " ")));
}

/** The codes a search in plain words may mean: those whose words contain it, and the code its own words would make. */
export function codesFor(q: string): { operations: string[]; records: string[]; parts: string[] } {
  const needle = q.trim().toLowerCase().replace(/\s+/g, " ");
  if (!needle) return { operations: [], records: [], parts: [] };
  const has = (map: Record<string, string>) => Object.keys(map).filter((code) => map[code].toLowerCase().includes(needle));
  const [first, ...rest] = needle.split(" ");
  return { operations: has(OPERATIONS), records: has(RECORDS), parts: rest.length ? [`${first}.${rest.join("_")}`, [first, ...rest].join("_"), [first, ...rest].join("")] : [] };
}
