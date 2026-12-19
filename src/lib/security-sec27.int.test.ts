// Security review 2026-12-12, SEC-27: password reset and invite links carried their token in the
// query string (/reset-password?token=...). Caddy logs every request's address, so anyone who
// could read the logs could use an unused link (a reset lasts 1 hour, an invite 72). The token now
// goes after "#", which browsers never send to the server; the page reads it in the browser and
// posts it in the form's body. Links sent before the change still work.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resetPassword } from "@/app/reset-password/actions";
import { sendPasswordLink } from "@/lib/auth/reset";
import { db } from "@/lib/db";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@sec27.int.test";
const ids = { reset: "", invite: "" };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.authAttempt.deleteMany({ where: { OR: uids.map((id) => ({ ip: { startsWith: `${id}|` } })) } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: uids } }, { entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityType: "User", entityId: { in: uids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const mailOf = (userId: string) => db.emailMessage.findFirstOrThrow({ where: { entityType: "User", entityId: userId }, orderBy: { createdAt: "desc" } });
const tokenIn = (text: string) => /\/reset-password#token=([A-Za-z0-9_-]+)/.exec(text)?.[1];
const form = (token: string, password: string) => {
  const f = new FormData();
  f.set("token", token);
  f.set("password", password);
  f.set("confirm", password);
  return f;
};

beforeAll(async () => {
  await cleanup();
  for (const kind of ["reset", "invite"] as const) {
    const user = await db.user.create({ data: { email: `${kind}${MARK}`, name: `SEC27 ${kind}`, userType: "TECHNICIAN" } });
    ids[kind] = user.id;
    await sendPasswordLink(user, kind);
  }
});

afterAll(cleanup);

describe("SEC-27: password links keep the token out of the address the server sees", () => {
  it("reset and invite mails carry the token after #, never in the query string", async () => {
    for (const kind of ["reset", "invite"] as const) {
      const mail = await mailOf(ids[kind]);
      for (const body of [mail.textBody ?? "", mail.htmlBody ?? ""]) {
        expect(tokenIn(body), kind).toMatch(/^[A-Za-z0-9_-]{40,}$/);
        expect(body, kind).not.toContain("?token=");
        expect(body, kind).not.toContain("&token=");
      }
    }
  });

  it("the token from the link sets the password, once", async () => {
    const token = tokenIn((await mailOf(ids.reset)).textBody ?? "")!;
    await expect(resetPassword(undefined, form(token, "New-pass-SEC27-ok"))).rejects.toThrow("REDIRECT:/login?reset=1");
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.reset } })).passwordHash).toBeTruthy();
    expect(await resetPassword(undefined, form(token, "Other-pass-SEC27-ok"))).toEqual({ error: expect.stringContaining("invalid or has expired") });
  });
});
