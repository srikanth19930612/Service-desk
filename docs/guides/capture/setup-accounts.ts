// The doc capture accounts (fictional people of the sample data) and where their passwords are kept.
import os from "node:os";
import path from "node:path";

export const DOC_MAIL = "@sample.svntech.local";
export const DOC_ACCOUNTS = {
  admin: { email: `asha.thomas${DOC_MAIL}`, name: "Asha Thomas", env: "DOCS_ADMIN_PASSWORD" },
  tech: { email: `priya.nair${DOC_MAIL}`, name: "Priya Nair", env: "DOCS_TECH_PASSWORD" },
  requester: { email: `meera.iyer${DOC_MAIL}`, name: "Meera Iyer", env: "DOCS_REQUESTER_PASSWORD" },
  approver: { email: `suresh.babu${DOC_MAIL}`, name: "Suresh Babu", env: "DOCS_APPROVER_PASSWORD" },
} as const;
export type DocAccount = keyof typeof DOC_ACCOUNTS;

/** Outside the project, written by setup.ts, read by the capture config; never printed. */
export const ENV_FILE = process.env.DOCS_CAPTURE_ENV ?? path.join(os.tmpdir(), "servicedesk-docs-capture.env");
