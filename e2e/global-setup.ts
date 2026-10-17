import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const pw = () => `E2e-${randomBytes(12).toString("base64url")}1a`;

// Creates throwaway users with random passwords for this run only.
export default async function globalSetup() {
  process.env.E2E_ADMIN_PASSWORD = pw();
  process.env.E2E_REQUESTER_PASSWORD = pw();
  process.env.E2E_TECH_PASSWORD = pw();
  process.env.E2E_EDITOR_PASSWORD = pw();
  process.env.E2E_OTHER_PASSWORD = pw();
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "setup"], { stdio: "inherit", env: process.env, shell: true });
}
