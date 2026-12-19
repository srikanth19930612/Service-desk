// SEC-37: gaps in how production is run. Setup could be opened from anywhere on the internet (now
// only from SETUP_ALLOWED_ADDRESSES, when set), one address could send requests without end, an
// administrator could have backups deleted after a day, and the containers had rights they do not
// need. The containers themselves were tried on a throwaway production stack; here the compose
// files are held to what worked there.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { backUpNow, saveBackups } from "@/app/(console)/admin/backups/actions";
import { GET as systemLogFile } from "@/app/(console)/admin/system-log/export/route";
import Forbidden from "@/app/forbidden/page";
import { can, getCurrentUser, hashToken, requireAdmin, requirePermission } from "@/lib/auth/session";
import { requiredForUser } from "@/lib/auth/two-factor";
import { queueScheduledBackup } from "@/lib/backups/service";
import { db } from "@/lib/db";
import { checkEnvironment } from "@/lib/env-check";
import { resetRateLimit } from "@/lib/net/rate-limit";
import { getSetting, saveSetting } from "@/lib/settings";
import { proxy } from "@/proxy";

const state = vi.hoisted(() => ({ token: "", from: null as string | null }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: state.token }), set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(state.from ? { "x-forwarded-for": state.from } : {}),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec37.int.test";
const ROLE = "SEC37 test administrators";
const TOKEN = "sec37-session-token";
const OFFICE = "203.0.113.7";
const HOME = "192.0.2.55";
const env = process.env as Record<string, string | undefined>;
const KEYS = ["SETUP_ALLOWED_ADDRESSES", "TRUSTED_PROXY_COUNT", "RATE_LIMIT_PER_MINUTE", "BACKUP_MIN_KEEP_DAYS"] as const;
const before = Object.fromEntries(KEYS.map((k) => [k, env[k]]));
const restoreEnv = () => {
  for (const k of KEYS) if (before[k] === undefined) delete env[k]; else env[k] = before[k];
};
let admin = "";
let jobsBefore: number[] = [];
let settings: Awaited<ReturnType<typeof getSetting<"backups">>>;
let twoFactor: Awaited<ReturnType<typeof getSetting<"twoFactor">>>;

async function clear() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.backupJob.deleteMany({ where: { OR: [{ requestedById: { in: ids } }, { id: { notIn: jobsBefore }, trigger: "schedule" }] } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.role.deleteMany({ where: { name: ROLE } });
}

beforeAll(async () => {
  jobsBefore = (await db.backupJob.findMany({ select: { id: true } })).map((j) => j.id);
  [settings, twoFactor] = [await getSetting("backups"), await getSetting("twoFactor")];
  await clear();
  const role = await db.role.create({
    data: { name: ROLE, permissions: { create: [{ module: "admin.data", action: "manage", scope: "ALL" }, { module: "requests", action: "view", scope: "ALL" }] } },
  });
  const user = await db.user.create({ data: { email: `admin${MARK}`, name: "SEC37 Admin", userType: "TECHNICIAN", roles: { create: { roleId: role.id } } } });
  admin = user.id;
  await db.session.create({ data: { tokenHash: hashToken(TOKEN), userId: admin, expiresAt: new Date(Date.now() + 3_600_000) } });
});

beforeEach(() => {
  restoreEnv();
  Object.assign(env, { TRUSTED_PROXY_COUNT: "1" });
  delete env.SETUP_ALLOWED_ADDRESSES;
  delete env.BACKUP_MIN_KEEP_DAYS;
  Object.assign(state, { token: TOKEN, from: HOME });
  resetRateLimit();
});

afterEach(async () => {
  await saveSetting("backups", settings);
  await saveSetting("twoFactor", twoFactor);
  await db.backupJob.deleteMany({ where: { OR: [{ requestedById: admin }, { id: { notIn: jobsBefore }, trigger: "schedule" }] } });
});

afterAll(async () => {
  await clear();
  restoreEnv();
  resetRateLimit();
});

const form = (keepDays: string) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ enabled: "on", frequency: "daily", time: "02:15", keepDays, folder: "" })) f.set(k, v);
  return f;
};

describe("Setup from the listed addresses only", () => {
  it("is open from anywhere while none is listed", async () => {
    expect((await requireAdmin("admin.data")).id).toBe(admin);
  });

  it("works from the office", async () => {
    env.SETUP_ALLOWED_ADDRESSES = `${OFFICE}, 2001:db8:12::/48`;
    for (const from of [OFFICE, "2001:db8:12::9"]) {
      state.from = from;
      expect((await requireAdmin("admin.data")).id).toBe(admin);
      expect((await systemLogFile(new Request("http://desk/admin/system-log/export"))).status).toBe(200);
    }
  });

  it.each([
    ["elsewhere", HOME],
    ["an office address the visitor only claims", `${OFFICE}, ${HOME}`],
    ["an address that is not known", null],
  ])("refuses pages, actions and downloads from %s", async (_what, from) => {
    env.SETUP_ALLOWED_ADDRESSES = OFFICE;
    state.from = from;
    await expect(requireAdmin("admin.data")).rejects.toThrow("REDIRECT:/forbidden");
    await expect(saveBackups({}, form("30"))).rejects.toThrow("REDIRECT:/forbidden");
    await expect(backUpNow({}, new FormData())).rejects.toThrow("REDIRECT:/forbidden");
    expect((await systemLogFile(new Request("http://desk/admin/system-log/export"))).status).toBe(403);
    expect(await db.backupJob.count({ where: { requestedById: admin } })).toBe(0);
  });

  it("leaves the rest of the desk as it was, and says why Setup is shut", async () => {
    env.SETUP_ALLOWED_ADDRESSES = OFFICE;
    const user = (await getCurrentUser())!;
    expect(can(user, "requests", "view")).toBe(true);
    expect((await requirePermission("requests", "view")).scope).toBe("ALL");
    expect(user.setupAway).toBe(true);
    expect(renderToStaticMarkup(await Forbidden())).toContain(`you are at ${HOME}`);
    state.from = OFFICE;
    expect(renderToStaticMarkup(await Forbidden())).toContain("Ask an administrator to grant the required role.");
  });

  it("still asks administrators who are elsewhere for two-factor sign-in", async () => {
    env.SETUP_ALLOWED_ADDRESSES = OFFICE;
    await saveSetting("twoFactor", { ...twoFactor, required: "admins" });
    expect(await requiredForUser(admin, "TECHNICIAN")).toBe(true);
  });
});

describe("the limit on requests", () => {
  const visit = (from: string, cookie?: string, url = "http://desk.test/login") => proxy(new NextRequest(url, { headers: { "x-forwarded-for": from, ...(cookie ? { cookie: `sd_session=${cookie}` } : {}) } }));

  it("answers 429 to an address that sends too many, and to nobody else", () => {
    env.RATE_LIMIT_PER_MINUTE = "5";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (let i = 0; i < 5; i++) expect(visit(HOME, `made-up-${i}`).status).toBe(200);
    const refused = visit(HOME, "made-up-6");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(refused.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    // Writing another address in front of the one our proxy saw does not help.
    expect(visit(`198.51.100.1, ${HOME}`).status).toBe(429);
    expect(visit(OFFICE).status).toBe(200);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("counts a person who is signed in on their own once the app has accepted them", async () => {
    env.RATE_LIMIT_PER_MINUTE = "5";
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (let i = 0; i < 6; i++) visit(OFFICE);
    expect(visit(OFFICE, TOKEN).status).toBe(429);
    await getCurrentUser();
    for (let i = 0; i < 25; i++) expect(visit(OFFICE, TOKEN, "http://desk.test/requests").status).toBe(200);
    expect(visit(OFFICE, TOKEN, "http://desk.test/requests").status).toBe(429);
    vi.restoreAllMocks();
  });
});

describe("how long backups are kept", () => {
  it("cannot be set below the server's limit", async () => {
    expect((await saveBackups({}, form("6")))?.fieldErrors?.keepDays?.[0]).toContain("at least 7 days");
    expect(await saveBackups({}, form("7"))).toMatchObject({ ok: true });
    env.BACKUP_MIN_KEEP_DAYS = "30";
    expect((await saveBackups({}, form("29")))?.fieldErrors?.keepDays?.[0]).toContain("at least 30 days");
  });

  it("counts as the limit when an older, lower number is saved", async () => {
    await saveSetting("backups", { ...settings, enabled: true, frequency: "daily", weekdays: [], time: "00:00", keepDays: 1, folder: "", since: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    await db.backupJob.updateMany({ where: { id: { notIn: jobsBefore }, status: "PENDING" }, data: { status: "EXPIRED" } });
    expect(await backUpNow({}, new FormData())).toMatchObject({ ok: true });
    await queueScheduledBackup();
    const jobs = await db.backupJob.findMany({ where: { id: { notIn: jobsBefore } }, select: { trigger: true, keepDays: true } });
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) expect(j, j.trigger).toMatchObject({ keepDays: 7 });
  });

  const IMAGE = "node:24-bookworm-slim";
  const haveImage = spawnSync("docker", ["image", "inspect", IMAGE], { stdio: "ignore" }).status === 0;
  it.skipIf(!haveImage)("is what the server's script goes by, whatever the database says", { timeout: 120_000 }, () => {
    const out = execFileSync(
      "docker",
      ["run", "--rm", "--network", "none", "-v", `${path.resolve("scripts").replace(/\\/g, "/")}:/in:ro`, IMAGE, "bash", "-c", "tr -d '\\r' < /in/test/sec37.sh > /t.sh; bash /t.sh /in"],
      { encoding: "utf8" },
    );
    expect(out.split("\n").filter((l) => l.startsWith("not ok") || l.startsWith("#"))).toEqual([]);
    expect(out.match(/^ok /gm)).toHaveLength(9);
  });
});

describe("the server's settings", () => {
  const good = { NODE_ENV: "production", DATABASE_URL: "postgresql://x", APP_URL: "https://desk.example.com", TZ: "UTC", SMTP_HOST: "s", SMTP_FROM: "d", SETTINGS_SECRET_KEY: Buffer.alloc(32, 1).toString("base64") };
  it("stop the start when they cannot be read", () => {
    expect(checkEnvironment({ ...good, SETUP_ALLOWED_ADDRESSES: OFFICE, RATE_LIMIT_PER_MINUTE: "0", BACKUP_MIN_KEEP_DAYS: "14" }).errors).toEqual([]);
    expect(checkEnvironment({ ...good, SETUP_ALLOWED_ADDRESSES: "", RATE_LIMIT_PER_MINUTE: "", BACKUP_MIN_KEEP_DAYS: "" }).errors).toEqual([]);
    expect(checkEnvironment({ ...good, SETUP_ALLOWED_ADDRESSES: `${OFFICE}, office`, RATE_LIMIT_PER_MINUTE: "lots", BACKUP_MIN_KEEP_DAYS: "0" }).errors).toEqual([
      expect.stringMatching(/^SETUP_ALLOWED_ADDRESSES .*: office\./),
      expect.stringMatching(/^RATE_LIMIT_PER_MINUTE/),
      expect.stringMatching(/^BACKUP_MIN_KEEP_DAYS/),
    ]);
    expect(checkEnvironment({ ...good, SETUP_ALLOWED_ADDRESSES: OFFICE, TRUSTED_PROXY_COUNT: "0" }).errors).toEqual([expect.stringMatching(/needs TRUSTED_PROXY_COUNT/)]);
  });
});

describe("the containers", () => {
  /** The text of each service in a compose file, by name. */
  const services = (file: string) => {
    const text = readFileSync(file, "utf8").replace(/\r/g, "");
    const byName: Record<string, string> = {};
    let name = "";
    for (const line of text.slice(text.indexOf("\nservices:\n") + 11).split("\n")) {
      if (/^\S/.test(line)) break;
      const start = /^ {2}([a-z-]+):$/.exec(line);
      if (start) byName[(name = start[1])] = "";
      else if (name) byName[name] += `${line}\n`;
    }
    return { text, byName };
  };

  it.each([
    ["docker-compose.prod.yml", ["db-role", "migrate", "web", "worker"]],
    ["docker-compose.drill.yml", ["db-role", "migrate", "web"]],
  ])("in %s run without rights they do not need", (file, app) => {
    const { text, byName } = services(file);
    const hardened = /x-hardened: &hardened\n((?: {2}.*\n)+)/.exec(text)?.[1] ?? "";
    expect(hardened).toContain('security_opt: ["no-new-privileges:true"]');
    expect(hardened).toContain('cap_drop: ["ALL"]');
    expect(hardened).toContain("read_only: true");
    for (const name of app) expect(byName[name], name).toMatch(/<<: \*(hardened|app)\n/);
    if (text.includes("x-app:")) expect(text).toMatch(/x-app: &app\n {2}<<: \*hardened\n/);
    const others = Object.keys(byName).filter((n) => !app.includes(n));
    expect(others).toEqual(file.includes("prod") ? ["db", "caddy"] : ["db"]);
    for (const name of others) {
      expect(byName[name], name).toContain('security_opt: ["no-new-privileges:true"]');
      expect(byName[name], name).toContain('cap_drop: ["ALL"]');
    }
  });
});
