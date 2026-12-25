// Phase 35: lists, links and record actions from the deep review, through the services.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openAnnouncement } from "@/lib/announcements";
import { emailAssetUser, setAssetLoanable } from "@/lib/assets/record-actions";
import { AssetError, createAsset, lendAsset } from "@/lib/assets/service";
import { saveLicense } from "@/lib/assets/software";
import { createChange, linkProblem, updateChange } from "@/lib/changes/service";
import { copyAsset, copyChange, copyProblem, copyProject, duplicatePurchase, saveProjectAsTemplate } from "@/lib/copy-records";
import { db } from "@/lib/db";
import { generateNow, saveSchedule } from "@/lib/maintenance/service";
import { sendProblemNotification } from "@/lib/problems/notify";
import { createProblem, linkRequest as linkProblemRequest, updateProblem } from "@/lib/problems/service";
import { saveProject, saveTask as saveProjectTask } from "@/lib/projects/service";
import { purchaseDefaultValues } from "@/lib/purchases/options";
import { savePurchase } from "@/lib/purchases/service";
import { linkChanges, linkReleaseProblem, setParentRelease, unlinkChanges } from "@/lib/record-links";
import { createRelease } from "@/lib/releases/service";
import { archiveClosedRequests } from "@/lib/requests/archive";
import { addComment, createRequest, SYSTEM_ACTOR, updateRequest } from "@/lib/requests/service";
import { getSetting, saveSetting, type SettingKey } from "@/lib/settings";
import { createSolution, decideRevision, decideSolution, updateSolution } from "@/lib/solutions/service";
import { LOOKUPS } from "@/lib/lookups";
import { loadPurchaseOptions, purchaseKeep } from "@/lib/purchases/options";
import { processInboundEmails } from "@/lib/requests/inbound";
import { formatRef } from "@/lib/requests/ref";

const MARK = "@p35.int.test";
const P = "INTP35 ";

type Who = { id: string; name: string; type: "user" };
let tech: Who;
let other: Who;
let requester: Who;
let third: Who;
let requester2: Who;
const touched: SettingKey[] = ["operations", "assets", "requests", "closure", "solutions"];
const saved: Partial<Record<SettingKey, unknown>> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { fromAddress: { endsWith: MARK } }] } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  for (const [entity, delegate] of [
    ["Problem", db.problem],
    ["Change", db.change],
    ["Release", db.release],
    ["Project", db.project],
    ["PurchaseOrder", db.purchaseOrder],
    ["Solution", db.solution],
  ] as const) {
    const rows = await (delegate as typeof db.problem).findMany({ where: { title: { startsWith: P } }, select: { id: true } });
    const ids = rows.map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await (delegate as typeof db.problem).deleteMany({ where: { id: { in: ids } } });
  }
  // Notifications sent by hand from a problem carry their own tag (Phase 44).
  await db.emailMessage.deleteMany({ where: { entityType: "ProblemNotification", subject: { startsWith: P } } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Asset", entityId: { in: assets.map((a) => a.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Asset", entityId: { in: assets.map((a) => a.id) } } });
  await db.assetLoan.deleteMany({ where: { assetId: { in: assets.map((a) => a.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  const licenses = await db.softwareLicense.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: licenses.map((l) => l.id) } } });
  await db.softwareLicense.deleteMany({ where: { id: { in: licenses.map((l) => l.id) } } });
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.softwareLicenseType.deleteMany({ where: { name: { startsWith: P } } });
  await db.manufacturer.deleteMany({ where: { name: { startsWith: P } } });
  await db.service.deleteMany({ where: { name: { startsWith: P } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.projectTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.maintenanceSchedule.deleteMany({ where: { name: { startsWith: P } } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  for (const k of touched) saved[k] = await getSetting(k);
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const mk = async (n: string, type: "TECHNICIAN" | "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P35 ${n}`, userType: type, ...(type === "TECHNICIAN" ? { roles: { create: { roleId: admin.id } } } : {}) } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  tech = await mk("tech", "TECHNICIAN");
  other = await mk("other", "TECHNICIAN");
  requester = await mk("requester", "REQUESTER");
  requester2 = await mk("requester2", "REQUESTER");
  third = await mk("third", "TECHNICIAN");
});

afterAll(async () => {
  for (const k of touched) await saveSetting(k, saved[k] as never);
  await cleanup();
  await db.$disconnect();
});

const laptop = () => db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" } });
const standardWorkflow = () => db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
const outbox = (to: string, subject?: string) => db.emailMessage.count({ where: { direction: "OUTBOUND", toAddresses: { has: to }, ...(subject ? { subject: { contains: subject } } : {}) } });

describe("licence types and services", () => {
  it("ships the reference's licence and service types", async () => {
    expect(await db.softwareLicenseType.count({ where: { name: { in: ["Individual", "Volume", "Enterprise (Perpetual)", "OEM", "Client Access License", "Trial License"] } } })).toBe(6);
    expect(await db.serviceType.count({ where: { name: { in: ["Labour", "Infrastructure", "Training / consultancy", "Annual maintenance service", "Others"] } } })).toBe(5);
  });

  it("a licence's type decides how it counts, and must fit the software's manufacturer", async () => {
    const maker = await db.manufacturer.create({ data: { name: `${P}Maker` } });
    const software = await db.software.create({ data: { name: `${P}Suite`, manufacturerId: maker.id } });
    const volume = await db.softwareLicenseType.findFirstOrThrow({ where: { name: "Volume", manufacturerId: null } });
    const enterprise = await db.softwareLicenseType.findFirstOrThrow({ where: { name: "Enterprise (Perpetual)", manufacturerId: null } });
    const single = await db.softwareLicenseType.findFirstOrThrow({ where: { name: "Individual", manufacturerId: null } });
    const a = await saveLicense(null, { softwareId: software.id, name: `${P}volume`, licenseTypeId: volume.id, seats: 25 }, tech);
    expect(a).toMatchObject({ licenseType: "VOLUME", seats: 25, licenseTypeId: volume.id });
    const b = await saveLicense(null, { softwareId: software.id, name: `${P}site`, licenseTypeId: enterprise.id, seats: 10 }, tech);
    expect(b).toMatchObject({ licenseType: "SITE", seats: null });
    const c = await saveLicense(null, { softwareId: software.id, name: `${P}single`, licenseTypeId: single.id }, tech);
    expect(c).toMatchObject({ licenseType: "PER_SEAT", seats: 1 });
    const otherMaker = await db.manufacturer.create({ data: { name: `${P}Other maker` } });
    const own = await db.softwareLicenseType.create({ data: { name: `${P}Their OEM`, manufacturerId: otherMaker.id, installations: "OEM" } });
    await expect(saveLicense(null, { softwareId: software.id, name: `${P}wrong`, licenseTypeId: own.id }, tech)).rejects.toMatchObject({ fieldErrors: { licenseTypeId: expect.any(Array) } });
  });

  it("orders services on purchase order lines, and a duplicate keeps them", async () => {
    const labour = await db.serviceType.findUniqueOrThrow({ where: { name: "Labour" } });
    const service = await db.service.create({ data: { name: `${P}Cabling`, serviceTypeId: labour.id, cost: 150 } });
    const po = await savePurchase(null, { title: `${P}order`, lines: [{ serviceId: service.id, description: "Cabling", quantity: 3, unitPrice: 150 }] }, tech);
    const copy = await duplicatePurchase(po.id, tech);
    expect(copy.id).not.toBe(po.id);
    expect(copy.status).toBe("DRAFT");
    const lines = await db.purchaseLine.findMany({ where: { orderId: copy.id } });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ serviceId: service.id, productId: null, quantity: 3 });
  });

  it("fills new purchase orders from the purchase defaults", async () => {
    const ops = await getSetting("operations");
    await saveSetting("operations", { ...ops, poSalesTaxPercent: 18, poTerms: "Net 30", poShippingAddress: null, poSigningAuthority: "Head of IT" });
    expect(await purchaseDefaultValues()).toMatchObject({ salesTaxPercent: 18, terms: "Net 30", signingAuthority: "Head of IT" });
    expect(await purchaseDefaultValues()).not.toHaveProperty("shippingAddress");
  });
});

describe("copying records", () => {
  it("copies a problem with its assets, and a change on the same workflow", async () => {
    const asset = await createAsset({ name: `${P}server`, productId: (await laptop()).id }, tech);
    const problem = await createProblem({ title: `${P}slow disk`, description: "Seen weekly", assetIds: [asset.id] }, tech);
    await updateProblem(problem.id, { rootCause: "Old firmware" }, tech);
    const copy = await copyProblem(problem.id, tech);
    expect(copy.number).not.toBe(problem.number);
    expect(copy).toMatchObject({ title: problem.title, description: "Seen weekly", rootCause: "Old firmware", status: "OPEN" });
    expect(await db.problemAsset.count({ where: { problemId: copy.id } })).toBe(1);

    const standard = await standardWorkflow();
    const { change } = await createChange({ title: `${P}patch`, workflowId: standard.id, rolloutPlan: "Step 1" }, tech, { canChooseWorkflow: true });
    const cc = await copyChange(change.id, tech, { canChooseWorkflow: true });
    expect(cc).toMatchObject({ title: change.title, workflowId: standard.id, rolloutPlan: "Step 1" });
  });

  it("copies a project with its plan and saves it as a template", async () => {
    const start = new Date("2026-11-02T00:00:00Z");
    const p = await saveProject(null, { title: `${P}rollout`, startDate: start }, tech);
    await db.projectMilestone.create({ data: { projectId: p.id, title: "Pilot", dueDate: new Date("2026-11-12T00:00:00Z") } });
    const pilot = await db.projectMilestone.findFirstOrThrow({ where: { projectId: p.id } });
    await saveProjectTask(p.id, null, { title: "Image ten laptops", milestoneId: pilot.id, startDate: start, dueDate: new Date("2026-11-05T00:00:00Z"), estimatedHours: 6 }, tech);
    const copy = await copyProject(p.id, tech, { title: `${P}rollout two`, withPlan: true });
    const tasks = await db.projectTask.findMany({ where: { projectId: copy.id }, include: { milestone: true } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: "Image ten laptops", percent: 0, status: "OPEN", estimatedHours: 6 });
    expect(tasks[0].milestone?.title).toBe("Pilot");
    const t = await saveProjectAsTemplate(p.id, `${P}laptop rollout`, tech);
    expect(t.milestones).toEqual([{ title: "Pilot", offsetDays: 10 }]);
    // Phase 186: a task's owner (when a member) and the tasks it waits on come along too.
    expect(t.tasks).toEqual([{ title: "Image ten laptops", milestone: "Pilot", startOffsetDays: 0, durationDays: 3, estimatedHours: 6, owner: null, after: [] }]);
    await expect(saveProjectAsTemplate(p.id, `${P}laptop rollout`, tech)).rejects.toMatchObject({ fieldErrors: { name: expect.any(Array) } });
  });

  it("copies an asset under new names, without serial number or user", async () => {
    const a = await createAsset({ name: `${P}desk laptop`, productId: (await laptop()).id, serialNumber: `${P}SN1`, userId: requester.id, purchaseCost: 900 }, tech);
    const copies = await copyAsset(a.id, [`${P}desk laptop 2`, `${P}desk laptop 3`], tech);
    expect(copies).toHaveLength(2);
    for (const c of copies) {
      expect(c.tag).not.toBe(a.tag);
      expect(c).toMatchObject({ serialNumber: null, userId: null, productId: a.productId });
      expect(Number(c.purchaseCost)).toBe(900);
    }
    await expect(copyAsset(a.id, [`${P}same`, `${P}SAME`], tech)).rejects.toBeInstanceOf(AssetError);
  });
});

describe("fixes from the Phase 35 review", () => {
  it("a copy made by someone who may not choose workflows goes through CAB", async () => {
    const standard = await standardWorkflow();
    expect(standard.stages).not.toContain("cab");
    const { change } = await createChange({ title: `${P}no cab`, workflowId: standard.id }, tech, { canChooseWorkflow: true });
    const copy = await copyChange(change.id, tech);
    const wf = await db.changeWorkflow.findUniqueOrThrow({ where: { id: copy.workflowId } });
    expect(wf.stages).toContain("cab");
  });

  it("emails each requester separately, without the console link", async () => {
    const problem = await createProblem({ title: `${P}two requesters` }, tech);
    for (const who of [requester, requester2]) {
      const r = await createRequest({ kind: "INCIDENT", subject: `${P}vpn for ${who.name}`, requesterId: who.id, description: "x" }, tech);
      await linkProblemRequest(problem.id, r.id, tech);
    }
    expect(await sendProblemNotification(problem.id, { audience: "requesters", subject: `${P}separately`, message: "Fixed soon." }, tech)).toBe(2);
    const sent = await db.emailMessage.findMany({ where: { direction: "OUTBOUND", subject: `${P}separately` } });
    expect(sent).toHaveLength(2);
    for (const m of sent) {
      expect(m.toAddresses).toHaveLength(1);
      expect(m.textBody ?? "").not.toContain("/problems/");
    }
  });

  it("refuses a maintenance sub category or item outside the chosen chain", async () => {
    const sub = await db.subCategory.findFirstOrThrow({ include: { items: { take: 1 } } });
    const otherCategory = await db.category.findFirstOrThrow({ where: { id: { not: sub.categoryId } } });
    const base = { name: `${P}chain`, kind: "REQUEST" as const, subject: `${P}chain`, requesterId: requester.id, startsAt: new Date(Date.now() + 86_400_000), recurrence: "NONE" as const, timeZone: "UTC" };
    await expect(saveSchedule(null, { ...base, requestFields: { subCategoryId: sub.id } }, tech.id)).rejects.toMatchObject({ fieldErrors: { rf_subCategoryId: expect.any(Array) } });
    await expect(saveSchedule(null, { ...base, requestFields: { categoryId: otherCategory.id, subCategoryId: sub.id } }, tech.id)).rejects.toMatchObject({ fieldErrors: { rf_subCategoryId: expect.any(Array) } });
    const ok = await saveSchedule(null, { ...base, requestFields: { categoryId: sub.categoryId, subCategoryId: sub.id, ...(sub.items[0] ? { itemId: sub.items[0].id } : {}) } }, tech.id);
    expect(ok.requestFields).toMatchObject({ subCategoryId: sub.id });
  });

  it("an approver who changes someone's pending article cannot approve it alone", async () => {
    const solutions = await getSetting("solutions");
    await saveSetting("solutions", { ...solutions, requireApproval: true, approveOwn: false });
    const s = await createSolution({ title: `${P}printer jams`, content: "Open tray 2." }, other, { submit: true, canApprove: false });
    expect(s.status).toBe("PENDING_APPROVAL");
    await updateSolution(s.id, { title: `${P}printer jams`, content: "Open tray 2 and remove the paper." }, tech, { submit: true, canApprove: true });
    await expect(decideSolution(s.id, "APPROVED", null, tech)).rejects.toThrow(/Another approver/);
    await decideSolution(s.id, "APPROVED", null, third);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("APPROVED");
  });

  it("checks the maintenance chain the template completes", async () => {
    const sub = await db.subCategory.findFirstOrThrow();
    const otherCategory = await db.category.findFirstOrThrow({ where: { id: { not: sub.categoryId } } });
    const template = await db.requestTemplate.create({ data: { name: `${P}laptop template`, kind: "SERVICE_REQUEST", defaults: { categoryId: sub.categoryId, subCategoryId: sub.id } } });
    const base = { name: `${P}template chain`, kind: "REQUEST" as const, subject: `${P}template chain`, requesterId: requester.id, templateId: template.id, startsAt: new Date(Date.now() + 86_400_000), recurrence: "NONE" as const, timeZone: "UTC" };
    // The template's sub category would land under the schedule's other category on every run.
    await expect(saveSchedule(null, { ...base, requestFields: { categoryId: otherCategory.id } }, tech.id)).rejects.toMatchObject({ fieldErrors: { rf_categoryId: expect.any(Array) } });
    // Without a category of its own the template's whole chain is used and fits.
    expect((await saveSchedule(null, { ...base, requestFields: {} }, tech.id)).id).toBeTruthy();
  });

  it("an approver who edited a draft, or helped write a proposal, cannot approve it alone", async () => {
    const solutions = await getSetting("solutions");
    // Draft path: the approver edits the author's draft, the author then submits it.
    await saveSetting("solutions", { ...solutions, requireApproval: true, approveOwn: false });
    const draft = await createSolution({ title: `${P}draft help`, content: "First words." }, other, { submit: false });
    await updateSolution(draft.id, { title: `${P}draft help`, content: "First words, improved by the approver." }, tech, { submit: false, canApprove: true });
    await updateSolution(draft.id, { title: `${P}draft help`, content: "First words, improved by the approver." }, other, { submit: true, canApprove: false });
    await expect(decideSolution(draft.id, "APPROVED", null, tech)).rejects.toThrow(/Another approver/);
    await decideSolution(draft.id, "APPROVED", null, third);
    // Published path: the approver proposes changes, someone else refines them.
    const published = (await db.solution.findUniqueOrThrow({ where: { id: draft.id } }));
    expect(published.status).toBe("APPROVED");
    expect(published.contentEditorIds).toEqual([]);
    await updateSolution(draft.id, { title: `${P}draft help`, content: "A rewrite by the approver." }, tech, { canApprove: true });
    await updateSolution(draft.id, { title: `${P}draft help`, content: "A rewrite by the approver, with a typo fixed." }, other, { canApprove: false });
    const rev = await db.solutionRevision.findFirstOrThrow({ where: { solutionId: draft.id, status: "PENDING" } });
    expect(rev.contentEditorIds).toEqual([tech.id, other.id]);
    await expect(decideRevision(rev.id, "APPROVED", null, tech)).rejects.toThrow(/Another approver/);
    await decideRevision(rev.id, "APPROVED", null, third);
  });

  it("an approver who only changes the dates of a proposal may still approve it, and a re-proposal keeps its writers", async () => {
    const solutions = await getSetting("solutions");
    await saveSetting("solutions", { ...solutions, requireApproval: true, approveOwn: true });
    const s = await createSolution({ title: `${P}wifi steps`, content: "Forget the network." }, third, { submit: true, canApprove: true });
    await saveSetting("solutions", { ...solutions, requireApproval: true, approveOwn: false });
    // A non-approver proposes; an approver saves the same text with a new review date.
    await updateSolution(s.id, { title: `${P}wifi steps`, content: "Forget the network and join again." }, other, { canApprove: false });
    await updateSolution(s.id, { title: `${P}wifi steps`, content: "Forget the network and join again.", reviewAt: "2027-06-01" }, tech, { canApprove: true });
    const r1 = await db.solutionRevision.findFirstOrThrow({ where: { solutionId: s.id, status: "PENDING" } });
    expect(r1).toMatchObject({ authorId: other.id, contentEditorIds: [other.id] });
    // The approver rewrites it, the author refines it, a third approver sends it back.
    await updateSolution(s.id, { title: `${P}wifi steps`, content: "The approver's rewrite." }, tech, { canApprove: true });
    await updateSolution(s.id, { title: `${P}wifi steps`, content: "The approver's rewrite, refined." }, other, { canApprove: false });
    const rev = await db.solutionRevision.findFirstOrThrow({ where: { solutionId: s.id, status: "PENDING" } });
    await decideRevision(rev.id, "REJECTED", "Needs screenshots.", third);
    // The author proposes again from the sent-back text: the approver who helped write it still may not approve.
    await updateSolution(s.id, { title: `${P}wifi steps`, content: "The approver's rewrite, refined, with screenshots." }, other, { canApprove: false });
    const r2 = await db.solutionRevision.findFirstOrThrow({ where: { solutionId: s.id, status: "PENDING" } });
    expect(r2.contentEditorIds).toEqual(expect.arrayContaining([tech.id, other.id]));
    await expect(decideRevision(r2.id, "APPROVED", null, tech)).rejects.toThrow(/Another approver/);
  });

  it("keeps a requester's reply to a canceled request when email may not raise requests", async () => {
    const canceled = await db.status.findUniqueOrThrow({ where: { systemKey: "canceled" } });
    const requests = await getSetting("requests");
    await saveSetting("requests", { ...requests, reopenFromStatusIds: [], reopenWithinHours: 240, createFromEmail: false });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}no email requests`, requesterId: requester.id, description: "x" }, tech);
    await updateRequest(r.id, { statusId: canceled.id }, SYSTEM_ACTOR);
    const ref = formatRef(r, await getSetting("requests"));
    await db.emailMessage.create({
      data: { direction: "INBOUND", status: "RECEIVED", messageId: `<p35n-${Date.now()}@client.example>`, fromAddress: `requester${MARK}`, toAddresses: ["servicedesk@example.com"], subject: `Re: [${ref}] ${P}no email requests`, textBody: "One more thing.", headers: {} },
    });
    await processInboundEmails();
    expect(await db.requestComment.count({ where: { requestId: r.id, body: { contains: "One more thing" } } })).toBe(1);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } })).status.systemKey).toBe("canceled");
  });

  it("keeps a technician's email reply to a canceled request on that request", async () => {
    const canceled = await db.status.findUniqueOrThrow({ where: { systemKey: "canceled" } });
    const requests = await getSetting("requests");
    await saveSetting("requests", { ...requests, reopenFromStatusIds: [], reopenWithinHours: 240, createFromEmail: true });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}tech reply`, requesterId: requester.id, description: "x" }, tech);
    await updateRequest(r.id, { statusId: canceled.id }, SYSTEM_ACTOR);
    const ref = formatRef(r, await getSetting("requests"));
    await db.emailMessage.create({
      data: { direction: "INBOUND", status: "RECEIVED", messageId: `<p35t-${Date.now()}@client.example>`, fromAddress: `tech${MARK}`, toAddresses: ["servicedesk@example.com"], subject: `Re: [${ref}] ${P}tech reply`, textBody: "Closing note from the technician.", headers: {} },
    });
    await processInboundEmails();
    expect(await db.requestComment.count({ where: { requestId: r.id, body: { contains: "Closing note from the technician" } } })).toBe(1);
  });

  it("keeps an order's switched-off vendor on its edit form", async () => {
    const vendor = await db.vendor.create({ data: { name: `${P}Old vendor`, isActive: false } });
    expect((await loadPurchaseOptions()).vendor.some((o) => o.value === vendor.id)).toBe(false);
    expect((await loadPurchaseOptions(purchaseKeep({ vendorId: vendor.id }))).vendor.some((o) => o.value === vendor.id)).toBe(true);
  });

  it("licence type names are unique also without a manufacturer", async () => {
    const volume = await db.softwareLicenseType.findFirstOrThrow({ where: { name: "Volume", manufacturerId: null } });
    expect(await LOOKUPS["license-types"].validate!({ name: "volume", manufacturerId: null }, null)).toMatchObject({ name: expect.any(String) });
    expect(await LOOKUPS["license-types"].validate!({ name: "Volume", manufacturerId: null }, volume.id)).toBeNull();
  });

  it("keeps an inactive service on an order being edited", async () => {
    const svc = await db.service.create({ data: { name: `${P}Retired service`, isActive: false } });
    expect((await loadPurchaseOptions()).service.some((o) => o.value === svc.id)).toBe(false);
    expect((await loadPurchaseOptions({ serviceIds: [svc.id] })).service.some((o) => o.value === svc.id)).toBe(true);
  });

  // Phase 68: as in the reference, a reply to a request in one of the "remaining" completed
  // statuses (Canceled, with no list) is added to it quietly instead of raising a new one.
  it("an email reply to a canceled request stays on it", async () => {
    const canceled = await db.status.findUniqueOrThrow({ where: { systemKey: "canceled" } });
    const requests = await getSetting("requests");
    await saveSetting("requests", { ...requests, reopenFromStatusIds: [], reopenWithinHours: 240, createFromEmail: true });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}cancel me`, requesterId: requester.id, description: "x" }, tech);
    await updateRequest(r.id, { statusId: canceled.id }, SYSTEM_ACTOR);
    const ref = formatRef(r, await getSetting("requests"));
    await db.emailMessage.create({
      data: { direction: "INBOUND", status: "RECEIVED", messageId: `<p35-${Date.now()}@client.example>`, fromAddress: `requester${MARK}`, toAddresses: ["servicedesk@example.com"], subject: `Re: [${ref}] ${P}cancel me`, textBody: "Still broken.", headers: {} },
    });
    await processInboundEmails();
    expect(await db.requestComment.count({ where: { requestId: r.id, body: { contains: "Still broken" } } })).toBe(1);
    expect(await db.request.count({ where: { requesterId: requester.id, subject: { contains: `${P}cancel me` }, NOT: { id: r.id } } })).toBe(0);
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true } })).status.systemKey).toBe("canceled");
  });
});

describe("links between changes, releases and problems", () => {
  it("links changes both ways once, never to themselves", async () => {
    const standard = await standardWorkflow();
    const { change: a } = await createChange({ title: `${P}link a`, workflowId: standard.id }, tech, { canChooseWorkflow: true });
    const { change: b } = await createChange({ title: `${P}link b`, workflowId: standard.id }, tech, { canChooseWorkflow: true });
    await linkChanges(a.id, b.id, tech);
    await expect(linkChanges(b.id, a.id, tech)).rejects.toThrow(/already linked/);
    await expect(linkChanges(a.id, a.id, tech)).rejects.toThrow(/itself/);
    await unlinkChanges(b.id, a.id, tech);
    expect(await db.changeLink.count({ where: { OR: [{ fromId: a.id }, { toId: a.id }] } })).toBe(0);
  });

  it("puts releases under a parent without loops, and links problems", async () => {
    const parent = await createRelease({ title: `${P}quarterly` }, tech);
    const child = await createRelease({ title: `${P}payroll part` }, tech);
    const grandchild = await createRelease({ title: `${P}payroll fix` }, tech);
    await setParentRelease(child.id, parent.id, tech);
    await setParentRelease(grandchild.id, child.id, tech);
    await expect(setParentRelease(parent.id, grandchild.id, tech)).rejects.toThrow(/loop|under this one/i);
    await expect(setParentRelease(parent.id, parent.id, tech)).rejects.toThrow(/own parent/);
    expect(await db.release.count({ where: { parentId: parent.id } })).toBe(1);
    const problem = await createProblem({ title: `${P}payroll bug` }, tech);
    await linkReleaseProblem(parent.id, problem.id, "CAUSED", tech);
    expect(await db.releaseProblemLink.findUnique({ where: { releaseId_problemId: { releaseId: parent.id, problemId: problem.id } } })).toMatchObject({ kind: "CAUSED" });
  });
});

describe("asset and problem actions", () => {
  it("lends only loanable assets when the setting asks, and emails the user", async () => {
    const assets = await getSetting("assets");
    await saveSetting("assets", { ...assets, loanOnlyLoanable: true });
    const a = await createAsset({ name: `${P}loaner`, productId: (await laptop()).id }, tech);
    const due = new Date(Date.now() + 7 * 86_400_000);
    await expect(lendAsset(a.id, requester.id, due, null, tech)).rejects.toThrow(/loanable/);
    await setAssetLoanable(a.id, true, tech);
    await lendAsset(a.id, requester.id, due, null, tech);
    expect((await db.asset.findUniqueOrThrow({ where: { id: a.id } })).userId).toBe(requester.id);
    await emailAssetUser(a.id, { subject: `${P}please return`, message: "Due next week." }, tech);
    expect(await outbox(`requester${MARK}`, `${P}please return`)).toBe(1);
  });

  it("tells the technicians or the requesters of a problem's requests", async () => {
    const problem = await createProblem({ title: `${P}mail outage`, technicianId: other.id }, tech);
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}no mail`, requesterId: requester.id, technicianId: tech.id, description: "x" }, tech);
    await linkProblemRequest(problem.id, r.id, tech);
    // The problem's technician hears that a request was attached.
    expect(await outbox(`other${MARK}`, "attached")).toBe(1);
    expect(await sendProblemNotification(problem.id, { audience: "requesters", subject: `${P}update`, message: "Working on it." }, tech)).toBe(1);
    expect(await outbox(`requester${MARK}`, `${P}update`)).toBe(1);
    await expect(sendProblemNotification(problem.id, { audience: "addresses", subject: "x", message: "y" }, tech)).rejects.toThrow(/address/);
  });

  it("tells people removed from a change role", async () => {
    const standard = await standardWorkflow();
    const { change } = await createChange({ title: `${P}roles`, workflowId: standard.id, implementerId: other.id }, tech, { canChooseWorkflow: true });
    await updateChange(change.id, { implementerId: null }, tech);
    expect(await outbox(`other${MARK}`, "no longer have a role")).toBe(1);
    const problem = await createProblem({ title: `${P}linked to change` }, tech);
    await linkProblem(change.id, problem.id, tech);
  });
});

describe("request maintenance, reopen and archive", () => {
  it("raises requests with the whole request form and date variables", async () => {
    const impact = await db.impact.findFirstOrThrow();
    const mode = await db.mode.findFirstOrThrow();
    const s = await saveSchedule(
      null,
      {
        name: `${P}patch check`,
        kind: "REQUEST",
        subject: `${P}Patch check $date`,
        requesterId: requester.id,
        startsAt: new Date(Date.now() + 86_400_000),
        recurrence: "WEEKLY",
        weekdays: [1],
        timeZone: "UTC",
        requestFields: { impactId: impact.id, modeId: mode.id },
        emailsToNotify: ["ops@p35.example"],
      },
      tech.id,
    );
    await expect(saveSchedule(s.id, { ...s, description: s.description, until: s.until, requestFields: { levelId: "no-such-level" } } as never, tech.id)).rejects.toMatchObject({ fieldErrors: { rf_levelId: expect.any(Array) } });
    await generateNow(s.id, tech.id);
    const r = await db.request.findFirstOrThrow({ where: { subject: { startsWith: `${P}Patch check ` } } });
    expect(r.subject).toMatch(/^INTP35 Patch check \d{4}-\d{2}-\d{2}$/);
    expect(r).toMatchObject({ impactId: impact.id, modeId: mode.id, emailsToNotify: ["ops@p35.example"] });
  });

  it("reopens only from the statuses listed", async () => {
    const resolved = await db.status.findUniqueOrThrow({ where: { systemKey: "resolved" } });
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    const requests = await getSetting("requests");
    await saveSetting("requests", { ...requests, reopenWithinHours: 240, reopenFromStatusIds: [resolved.id] });
    const a = await createRequest({ kind: "INCIDENT", subject: `${P}reopen a`, requesterId: requester.id, description: "x" }, tech);
    const b = await createRequest({ kind: "INCIDENT", subject: `${P}reopen b`, requesterId: requester.id, description: "x" }, tech);
    await updateRequest(a.id, { statusId: resolved.id, resolution: "Fixed" }, SYSTEM_ACTOR);
    await updateRequest(b.id, { statusId: closed.id, resolution: "Fixed" }, SYSTEM_ACTOR);
    await addComment(a.id, { kind: "REQUESTER_MESSAGE", body: "Still broken" }, requester);
    await addComment(b.id, { kind: "REQUESTER_MESSAGE", body: "Still broken" }, requester);
    const after = await db.request.findMany({ where: { id: { in: [a.id, b.id] } }, include: { status: true } });
    expect(after.find((x) => x.id === a.id)!.status.statusType).toBe("IN_PROGRESS");
    expect(after.find((x) => x.id === b.id)!.status.systemKey).toBe("closed");
  });

  it("archives by status and leaves excluded templates alone", async () => {
    const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
    const template = await db.requestTemplate.create({ data: { name: `${P}keep forever`, kind: "INCIDENT" } });
    const a = await createRequest({ kind: "INCIDENT", subject: `${P}archive a`, requesterId: requester.id, description: "x" }, tech);
    const b = await createRequest({ kind: "INCIDENT", templateId: template.id, subject: `${P}archive b`, requesterId: requester.id, description: "x" }, tech);
    for (const r of [a, b]) await updateRequest(r.id, { statusId: closed.id, resolution: "Done" }, SYSTEM_ACTOR);
    const old = new Date(Date.now() - 40 * 86_400_000);
    await db.request.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { closedAt: old } });
    const closure = await getSetting("closure");
    await saveSetting("closure", { ...closure, archiveClosedAfterDays: 30, archiveStatusIds: [closed.id], archiveExcludeTemplateIds: [template.id], archiveBy: "closed" });
    await archiveClosedRequests();
    const rows = await db.request.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(rows.find((x) => x.id === a.id)!.archivedAt).not.toBeNull();
    expect(rows.find((x) => x.id === b.id)!.archivedAt).toBeNull();
  });
});

describe("solutions and announcements", () => {
  it("can stop approvers approving their own articles", async () => {
    const solutions = await getSetting("solutions");
    await saveSetting("solutions", { ...solutions, requireApproval: true, approveOwn: false });
    const s = await createSolution({ title: `${P}reset a password`, content: "Use the self-service page." }, tech, { submit: true, canApprove: true });
    expect(s.status).toBe("PENDING_APPROVAL");
    await expect(decideSolution(s.id, "APPROVED", null, tech)).rejects.toThrow(/Another approver/);
    await decideSolution(s.id, "APPROVED", null, other);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).status).toBe("APPROVED");
  });

  it("counts announcement views, and keeps console-only ones out of the portal", async () => {
    const a = await db.announcement.create({ data: { title: `${P}maintenance tonight`, body: "Down 22:00-23:00", isBanner: true, access: "PRIVATE" } });
    const techReader = { id: "p35-tech", userType: "TECHNICIAN" };
    expect((await openAnnouncement(a.id, techReader, "console"))?.viewCount).toBe(1);
    expect((await openAnnouncement(a.id, techReader, "console"))?.viewCount).toBe(2);
    expect(await openAnnouncement(a.id, techReader, "portal")).toBeNull();
    // A requester who opens the console address still only gets announcements shown to requesters.
    expect(await openAnnouncement(a.id, { id: "p35-requester", userType: "REQUESTER" }, "console")).toBeNull();
    expect((await db.announcement.findUniqueOrThrow({ where: { id: a.id } })).viewCount).toBe(2);
  });
});
