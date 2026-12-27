// Phase 502: Setup is for the whole desk. The rights on it that desks store at the scope "Site" for
// the Site Administrator open nothing, on the real sign-in data; the role's work on requests stays.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { watchRecipients } from "@/lib/monitoring/alerts";
import { ALL_PERMISSIONS, isSetupRight, scopeFor } from "@/lib/permissions";

const MARK = "@p502.int.test";
const ROLE = "INTP502 ";
const id = {} as Record<"site" | "full", string>;

async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.role.deleteMany({ where: { name: { startsWith: ROLE } } });
}
beforeAll(async () => {
  await cleanup();
  for (const [key, scope] of [["site", "SITE"], ["full", "ALL"]] as const) {
    const role = await db.role.create({ data: { name: `${ROLE}${key}`, permissions: { create: ALL_PERMISSIONS.filter((p) => p.module !== "passwords").map((p) => ({ ...p, scope })) } } });
    id[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P502 ${key}`, userType: "TECHNICIAN", roles: { create: { roleId: role.id } } } })).id;
  }
});
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("a role with Setup rights at its sites", () => {
  it("opens no part of Setup, and keeps its sites' records", async () => {
    const setup = ALL_PERMISSIONS.filter((p) => isSetupRight(p.module));
    expect(setup.length).toBe(8);
    const site = (await loadUserContext(id.site))!;
    const full = (await loadUserContext(id.full))!;
    for (const p of setup) expect([p.module, scopeFor(site.grants, p.module, p.action), scopeFor(full.grants, p.module, p.action)]).toEqual([p.module, null, "ALL"]);
    expect(scopeFor(site.grants, "requests", "edit")).toBe("SITE");
    expect(scopeFor(site.grants, "contracts", "view")).toBe("SITE");
  });

  it("does not hear of the desk's own alerts, which only Setup can show", async () => {
    const told = (await watchRecipients()).map((u) => u.id);
    expect([told.includes(id.site), told.includes(id.full)]).toEqual([false, true]);
  });
});
