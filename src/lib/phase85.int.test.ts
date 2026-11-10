// Phase 85: instance settings — the desk's name (top bar, sign-in, titles, mail footers), its
// logo (checked image types only, served publicly), and the day weeks start on.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as logoRoute } from "@/app/instance-logo/route";
import { db } from "@/lib/db";
import { InstanceError, nameSpan, saveInstance, sniffImage, withInstanceName } from "@/lib/instance";
import { renderEmailHtml } from "@/lib/mail/outbox";
import { weekStart } from "@/lib/scheduler";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p85.int.test";
let saved: Awaited<ReturnType<typeof getSetting<"instance">>>;
let actorId = "";
// The smallest valid PNG header and a JPEG start.
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

beforeAll(async () => {
  saved = await getSetting("instance");
  // Start without a logo, so replacing one in the test never deletes the desk's real file.
  await saveSetting("instance", { ...saved, logo: null });
  actorId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P85 Admin", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  // Put the stored setting back (its logo file, if any, was never touched by the test).
  await saveSetting("instance", saved);
  await db.auditLog.deleteMany({ where: { actorId } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.$disconnect();
});

describe("start day of the week", () => {
  it("snaps a day to the week's first day: Monday, Saturday or Sunday", () => {
    // Thursday 22 October 2026.
    expect(weekStart("2026-10-22", "UTC").toISODate()).toBe("2026-10-19");
    expect(weekStart("2026-10-22", "UTC", 7).toISODate()).toBe("2026-10-18");
    expect(weekStart("2026-10-22", "UTC", 6).toISODate()).toBe("2026-10-17");
    // A day that is itself the first day stays.
    expect(weekStart("2026-10-18", "UTC", 7).toISODate()).toBe("2026-10-18");
    expect(weekStart("2026-10-17", "UTC", 6).toISODate()).toBe("2026-10-17");
  });
});

describe("logo", () => {
  it("accepts PNG, JPEG, GIF and WebP by their bytes, never SVG", () => {
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(new TextEncoder().encode("GIF89a"))).toBe("image/gif");
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffImage(SVG)).toBeNull();
  });

  it("is stored with its checked type, served publicly, replaced and removed", async () => {
    const base = { name: "P85 Desk", description: "", startOfWeek: "SUNDAY" as const };
    await expect(saveInstance(base, { name: "logo.svg", data: SVG }, false, actorId)).rejects.toBeInstanceOf(InstanceError);
    await expect(saveInstance(base, { name: "big.png", data: new Uint8Array(600 * 1024).fill(1, 0).map((v, i) => (i < 8 ? PNG[i] : v)) }, false, actorId)).rejects.toThrow(/512 KB/);

    await saveInstance(base, { name: "logo.png", data: PNG }, false, actorId);
    let s = await getSetting("instance");
    expect(s).toMatchObject({ name: "P85 Desk", startOfWeek: "SUNDAY", logo: { mimeType: "image/png" } });
    let res = await logoRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);

    // A new logo replaces it; saving without a file keeps it; removing drops it.
    await saveInstance(base, { name: "logo.jpg", data: JPEG }, false, actorId);
    s = await getSetting("instance");
    expect(s.logo?.mimeType).toBe("image/jpeg");
    await saveInstance({ ...base, name: "P85 Desk 2" }, null, false, actorId);
    expect((await getSetting("instance")).logo?.mimeType).toBe("image/jpeg");
    await saveInstance(base, null, true, actorId);
    expect((await getSetting("instance")).logo).toBeNull();
    res = await logoRoute();
    expect(res.status).toBe(404);
  });
});

describe("name in mails", () => {
  it("is marked in the footer and brought up to date when sent", () => {
    const html = renderEmailHtml("Hello", ["Body"]);
    expect(html).toContain(nameSpan());
    const sent = withInstanceName(html, "Acme <IT>");
    expect(sent).toContain("<span data-instance-name>Acme &lt;IT&gt;</span>");
    expect(sent).not.toContain("SVNT Service Desk");
  });
});
