// Security review 2026-12-12, SEC-32: with no client address known, every sign-in and reset shared
// one "unknown" bucket, so 30 failures from anyone stopped everyone signing in; and each IPv6
// address was its own bucket, though one host can use a whole /64 of them. Now no address means
// only the per-account limits apply, and IPv6 addresses are counted by their /64.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import { login } from "@/app/login/actions";
import { ACCOUNT_LIMITS, isThrottled, LIMITS, recordAccountFailure, recordAttempt } from "@/lib/auth/throttle";
import { db } from "@/lib/db";

const state = vi.hoisted(() => ({ xff: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(state.xff ? { "x-forwarded-for": state.xff } : {}),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec32.int.test";
const PASSWORD = "Right-pass-SEC32";
const NET = "2001:db8:32:";
const proxyBefore = process.env.TRUSTED_PROXY_COUNT;
let email = "";
let userId = "";

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: [{ ip: { startsWith: NET } }, { kind: "login", ip: "unknown" }, ...ids.map((id) => ({ ip: { startsWith: `${id}|` } }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await db.session.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
/** Signs in with the right password from `xff` (no header: no address); "signed in" or the answer. */
async function signIn(xff: string) {
  state.xff = xff;
  try {
    return await login(undefined, form({ email, password: PASSWORD }));
  } catch (e) {
    if ((e as Error).message.startsWith("REDIRECT:")) return "signed in";
    throw e;
  }
}

beforeAll(async () => {
  await cleanup();
  email = `tech-${Date.now()}${MARK}`;
  userId = (await db.user.create({ data: { email, name: "SEC32 Tech", userType: "TECHNICIAN", passwordHash: await bcrypt.hash(PASSWORD, 4) } })).id;
});

afterAll(async () => {
  await cleanup();
  if (proxyBefore === undefined) delete process.env.TRUSTED_PROXY_COUNT;
  else process.env.TRUSTED_PROXY_COUNT = proxyBefore;
});

describe("SEC-32: no shared bucket without an address; IPv6 counted by /64", () => {
  it("with no address known, failures elsewhere never stop someone else signing in", async () => {
    process.env.TRUSTED_PROXY_COUNT = "0";
    for (let i = 0; i < LIMITS.login.max + 5; i++) await recordAttempt("login", null);
    expect(await isThrottled("login", null)).toBe(false);
    expect(await signIn("")).toBe("signed in");
  });

  it("failures from anywhere in one IPv6 /64 count together; another /64 is not held back", async () => {
    process.env.TRUSTED_PROXY_COUNT = "1";
    for (let i = 1; i <= LIMITS.login.max; i++) await recordAttempt("login", `${NET}1::${i.toString(16)}`);
    expect(await signIn(`${NET}1:ffff:ffff:ffff:ffff`)).toEqual({ error: expect.stringContaining("Too many failed sign-ins from your network") });
    expect(await signIn(`${NET}2::1`)).toBe("signed in");
  });

  it("an account's failures from one IPv6 /64 hold that /64 back on it, whichever address signs in", async () => {
    process.env.TRUSTED_PROXY_COUNT = "1";
    for (let i = 1; i <= ACCOUNT_LIMITS.perAddress; i++) await recordAccountFailure(userId, `${NET}5::${i}`);
    expect(await signIn(`${NET}5::99`)).toEqual({ error: expect.stringContaining("password") });
    expect(await db.auditLog.count({ where: { entityId: userId, action: "login.held_back" } })).toBe(1);
    expect(await signIn(`${NET}6::1`)).toBe("signed in");
  });
});
