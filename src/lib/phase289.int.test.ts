// Phase 289: an SLA or trigger whose stored conditions can no longer be read was treated as having no
// conditions, so it matched every request: such an SLA (first by order) took every new request, and
// such a trigger ran its actions on every request. It now matches nothing until it is saved again.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { matchSla } from "@/lib/requests/sla";

const P = "INTP289 ";

async function cleanup() {
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("an SLA whose conditions cannot be read", () => {
  it("matches no request, so the next SLA in order takes it", async () => {
    // First by order: a condition no longer valid (a number comparison on text).
    await db.sla.create({
      data: { name: `${P}unreadable`, kind: "INCIDENT", sortOrder: -9999, resolutionMinutes: 60, criteria: { match: "all", conditions: [{ field: "subject", operator: "gt", value: "abc" }] } },
    });
    await db.sla.create({
      data: { name: `${P}readable`, kind: "INCIDENT", sortOrder: -9998, resolutionMinutes: 60, criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "intp289" }] } },
    });
    expect((await matchSla(db as never, "INCIDENT", null, { subject: "INTP289 printer" }))?.name).toBe(`${P}readable`);
    // A request the readable one does not match is not taken by the unreadable one either.
    expect((await matchSla(db as never, "INCIDENT", null, { subject: "something else" }))?.name).not.toBe(`${P}unreadable`);
  });
});
