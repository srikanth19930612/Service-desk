import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";

afterAll(() => db.$disconnect());

describe("report library", () => {
  it("only uses fields its datasets define", async () => {
    const { LIBRARY } = await import("./library");
    const { DATASETS } = await import("./datasets");
    for (const l of LIBRARY) {
      const ds = DATASETS[l.config.dataset];
      expect(ds, l.key).toBeDefined();
      for (const g of [l.config.groupBy, l.config.groupBy2].filter(Boolean)) expect(ds.groups.some((x) => x.key === g), `${l.key} ${g}`).toBe(true);
      if (l.config.measure !== "count") expect(ds.measures.some((m) => m.key === l.config.measure), l.key).toBe(true);
      for (const c of l.config.columns) expect(ds.columns.some((x) => x.key === c), `${l.key} ${c}`).toBe(true);
      for (const f of Object.keys(l.config.filters)) expect(ds.filters.some((x) => x.key === f), `${l.key} ${f}`).toBe(true);
      if (l.config.dateField) expect(ds.dates.some((d) => d.key === l.config.dateField), l.key).toBe(true);
    }
  });
});

describe("every library report", () => {
  it("runs for someone who can see everything", async () => {
    const { LIBRARY } = await import("./library");
    const { runReport } = await import("./run");
    const { MODULES } = await import("@/lib/permissions");
    const grants = Object.keys(MODULES).map((module) => ({ module, action: "view", scope: "ALL" as const }));
    const admin = { id: "lib-test", email: "", name: "", userType: "TECHNICIAN" as const, siteId: null, groupIds: [], siteIds: [], grants };
    for (const l of LIBRARY) {
      const r = await runReport(l.config, admin);
      expect(r.ok ? "ok" : r.error, l.key).toBe("ok");
    }
  });
});
