// Several database tests draw the dashboards by calling their server components one after the other and
// reading the numbers. A component that lives in the browser (it has state) cannot be called that way
// and holds no number of its own, so it is left out of those drawings (Phase 437).
import { vi } from "vitest";

vi.mock("@/components/enlarge", () => ({ Enlarge: () => null }));
vi.mock("@/app/(console)/dashboard-request-work", () => ({ RequestWork: () => null }));
vi.mock("@/app/(console)/dashboard-task-work", () => ({ TaskWork: () => null }));
