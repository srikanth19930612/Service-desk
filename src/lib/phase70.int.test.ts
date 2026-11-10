// Phase 70: request maintenance carries the rest of the request form — status, impact details,
// assets, attachments and resolution.
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAsset } from "@/lib/assets/service";
import { db } from "@/lib/db";
import { deleteSchedule, generateNow, saveSchedule, storedFiles, type MaintenanceInput } from "@/lib/maintenance/service";
import { MAX_TOTAL_BYTES, readStoredFile, removeFiles, saveBuffer, storageRoot } from "@/lib/storage";

const MARK = "@p70.int.test";
const P = "INTP70 ";
let requesterId = "";
let techId = "";
let productId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const all = [...reqs, ...assets, ...schedules].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: all } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: all } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  for (const s of schedules) await deleteSchedule(s.id);
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const base = (name: string, over: Partial<MaintenanceInput> = {}): MaintenanceInput => ({
  name: `${P}${name}`,
  kind: "REQUEST",
  subject: `${P}${name} run`,
  requesterId,
  startsAt: new Date(Date.now() + 86_400_000),
  recurrence: "DAILY",
  interval: 1,
  timeZone: "UTC",
  ...over,
});
const exists = (key: string) => existsSync(path.join(storageRoot(), key));

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P70 Requester" } })).id;
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P70 Tech", userType: "TECHNICIAN" } })).id;
  productId = (await db.product.findFirstOrThrow()).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("request maintenance fields", () => {
  it("raise requests with the status, impact details, resolution, assets and their own copies of the files", async () => {
    const hold = await db.status.findFirstOrThrow({ where: { isActive: true, statusType: { not: "COMPLETED" }, stopTimer: true } });
    const asset = await createAsset({ name: `${P}Server`, productId }, { id: techId, name: "P70 Tech", type: "user" });
    const file = await saveBuffer("checklist.txt", "text/plain", Buffer.from("Check the fans."));
    const s = await saveSchedule(
      null,
      base("Fans", { requestFields: { statusId: hold.id }, impactDetails: "Server room only", resolution: "Fans cleaned.", assetIds: [asset.id] }),
      techId,
      { files: [file] },
    );
    expect(storedFiles(s.attachments)).toHaveLength(1);
    await generateNow(s.id, techId);
    const r = await db.request.findFirstOrThrow({ where: { requesterId, subject: `${P}Fans run` }, include: { attachments: true, assetLinks: true } });
    expect(r).toMatchObject({ statusId: hold.id, impactDetails: "Server room only", resolution: "Fans cleaned." });
    expect(r.assetLinks.map((l) => l.assetId)).toEqual([asset.id]);
    expect(r.attachments).toHaveLength(1);
    expect(r.attachments[0].storageKey).not.toBe(file.storageKey);
    expect((await readStoredFile(r.attachments[0].storageKey)).toString()).toBe("Check the fans.");
    // Deleting the schedule removes its own file; the request keeps its copy.
    await deleteSchedule(s.id);
    expect(exists(file.storageKey)).toBe(false);
    expect(exists(r.attachments[0].storageKey)).toBe(true);
  });

  it("refuse a completed status and assets that no longer exist", async () => {
    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    await expect(saveSchedule(null, base("Done", { requestFields: { statusId: resolved.id } }), techId)).rejects.toThrow(/not a completed one/);
    const gone = await createAsset({ name: `${P}Old printer`, productId }, { id: techId, name: "P70 Tech", type: "user" });
    await db.asset.update({ where: { id: gone.id }, data: { isDeleted: true } });
    await expect(saveSchedule(null, base("Gone", { assetIds: [gone.id] }), techId)).rejects.toThrow(/still exist/);
  });

  it("refuse files over the total size, and say which file is missing when one has gone", async () => {
    const big = { storageKey: "none/big", fileName: "big.bin", mimeType: "application/octet-stream", size: MAX_TOTAL_BYTES + 1 };
    await expect(saveSchedule(null, base("Too big"), techId, { files: [big] })).rejects.toThrow(/total/);
    const lost = await saveBuffer("lost.txt", "text/plain", Buffer.from("x"));
    const s = await saveSchedule(null, base("Lost"), techId, { files: [lost] });
    await removeFiles([lost]);
    await expect(generateNow(s.id, techId)).rejects.toThrow(/lost\.txt is missing/);
  });

  it("drop removed files from storage, and keep request fields off changes and tasks", async () => {
    const a = await saveBuffer("a.txt", "text/plain", Buffer.from("a"));
    const b = await saveBuffer("b.txt", "text/plain", Buffer.from("b"));
    const s = await saveSchedule(null, base("Files"), techId, { files: [a, b] });
    const kept = await saveSchedule(s.id, base("Files"), techId, { removeKeys: [a.storageKey] });
    expect(storedFiles(kept.attachments).map((f) => f.fileName)).toEqual(["b.txt"]);
    expect(exists(a.storageKey)).toBe(false);
    expect(exists(b.storageKey)).toBe(true);
    const change = await saveSchedule(s.id, base("Files", { kind: "CHANGE", resolution: "x", impactDetails: "y" }), techId);
    expect(change).toMatchObject({ resolution: null, impactDetails: null, assetIds: [] });
    expect(storedFiles(change.attachments)).toHaveLength(0);
    expect(exists(b.storageKey)).toBe(false);
  });
});
