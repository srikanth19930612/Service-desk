import { execFileSync } from "node:child_process";

// Removes the throwaway users and anything the tests created under the "E2E " marker.
export default async function globalTeardown() {
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "teardown"], { stdio: "inherit", shell: true });
}
