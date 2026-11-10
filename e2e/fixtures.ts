/** Throwaway accounts created for the test run. Passwords live only in the test process's env. */
export const E2E_ADMIN_EMAIL = "e2e-admin@e2e.test";
export const E2E_REQUESTER_EMAIL = "e2e-requester@e2e.test";
/** Technician restricted to "E2E Group A" (Technician role = group scope). */
export const E2E_TECH_EMAIL = "e2e-tech@e2e.test";
export const E2E_DOMAIN = "@e2e.test";
/** Technician whose role can edit requests but not assign or close them. */
export const E2E_EDITOR_EMAIL = "e2e-editor@e2e.test";
/** A second requester, in the same department as E2E_REQUESTER_EMAIL. */
export const E2E_OTHER_EMAIL = "e2e-other@e2e.test";
