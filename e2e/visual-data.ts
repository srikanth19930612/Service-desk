// Records for the screenshot spec (e2e/visual.spec.ts): problems, changes, releases, a project,
// assets, CIs, an order and a contract, all named "E2E ..." so the normal e2e cleanup removes
// them. Run by the spec after global setup has created the E2E people:
//   tsx e2e/visual-data.ts
import "dotenv/config";
import { db } from "../src/lib/db";
import { createAsset } from "../src/lib/assets/service";
import { createChange } from "../src/lib/changes/service";
import { addRelationship, saveCi } from "../src/lib/cmdb/service";
import { saveContract } from "../src/lib/contracts/service";
import { createProblem, linkRequest as linkProblemRequest } from "../src/lib/problems/service";
import { addMilestone } from "../src/lib/projects/milestones";
import { saveProject, saveTask as saveProjectTask } from "../src/lib/projects/service";
import { savePurchase } from "../src/lib/purchases/service";
import { createRelease } from "../src/lib/releases/service";
import { createRequest } from "../src/lib/requests/service";
import { createSolution } from "../src/lib/solutions/service";
import { addTask, setTaskStatus } from "../src/lib/work/items";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);

async function main() {
  if (await db.problem.findFirst({ where: { title: "E2E Shot CRM pages load slowly" }, select: { id: true } })) return;
  const [adminRow, techRow, requesterRow] = await Promise.all(
    [E2E_ADMIN_EMAIL, E2E_TECH_EMAIL, E2E_REQUESTER_EMAIL].map((email) => db.user.findUniqueOrThrow({ where: { email } })),
  );
  const admin = { id: adminRow.id, name: adminRow.name, type: "user" as const };
  const tech = { id: techRow.id, name: techRow.name, type: "user" as const };
  const priority = async (n: string) => (await db.priority.findFirst({ where: { name: n } }))?.id ?? null;

  // Problems, two with requests and tasks (some done) for the progress rings.
  const p1 = await createProblem({ title: "E2E Shot CRM pages load slowly", description: "Record pages take 20-30 seconds since the upgrade.", technicianId: tech.id, priorityId: await priority("High"), rootCause: "A dropped index.", workaround: "Open records from search." }, admin);
  const p2 = await createProblem({ title: "E2E Shot Wi-Fi drops every hour", description: "Users on the 3rd floor lose Wi-Fi at xx:00.", priorityId: await priority("Medium") }, admin);
  await createProblem({ title: "E2E Shot Printer queue stalls", description: "The 2nd floor queue stops after large jobs.", priorityId: await priority("Low") }, admin);
  for (const [problem, subjects] of [[p1, ["E2E Shot CRM is slow", "E2E Shot CRM record will not open"]], [p2, ["E2E Shot No Wi-Fi on 3rd floor"]]] as const) {
    for (const subject of subjects) {
      const r = await createRequest({ kind: "INCIDENT", subject, description: "Raised for the screenshots.", requesterId: requesterRow.id }, admin);
      await linkProblemRequest(problem.id, r.id, admin);
    }
  }
  const owner1 = { kind: "problem" as const, id: p1.id };
  const t1 = await addTask(owner1, { title: "Find the missing index" }, admin);
  await addTask(owner1, { title: "Rebuild it out of hours" }, admin);
  await setTaskStatus(owner1, t1.id, "COMPLETED", admin);

  // Changes and releases.
  const types = await db.changeType.findMany();
  for (const [title, type] of [["E2E Shot Rebuild the CRM indexes", "Standard"], ["E2E Shot Replace the 3rd floor access points", "Minor"], ["E2E Shot Upgrade the file server storage", "Major"]] as const) {
    const { change } = await createChange(
      { title, description: `${title.slice(9)}, out of hours.`, changeTypeId: types.find((t) => t.name === type)?.id ?? null, priorityId: await priority(type === "Major" ? "High" : "Medium"), requesterId: admin.id, ownerId: tech.id, scheduledStart: inDays(3), scheduledEnd: inDays(3.1), rolloutPlan: "Step by step.", backoutPlan: "Restore the snapshot." },
      admin,
    );
    if (type === "Major") {
      const owner = { kind: "change" as const, id: change.id };
      const t = await addTask(owner, { title: "Copy the shares" }, admin);
      await addTask(owner, { title: "Switch the mount points" }, admin);
      await setTaskStatus(owner, t.id, "COMPLETED", admin);
    }
  }
  await createRelease({ title: "E2E Shot CRM 12.4 and the index fix", description: "Vendor patch bundled with the index rebuild.", priorityId: await priority("High"), managerId: admin.id, engineerId: tech.id, scheduledStart: inDays(10), scheduledEnd: inDays(10.2) }, admin);
  await createRelease({ title: "E2E Shot Wi-Fi controller firmware 8.2", description: "Firmware with the hourly-drop fix.", priorityId: await priority("Medium"), managerId: tech.id, scheduledStart: inDays(14), scheduledEnd: inDays(14.1) }, admin);

  // A project with milestones and tasks.
  const project = await saveProject(null, { title: "E2E Shot Laptop refresh", description: "Replace every laptop older than four years.", statusId: "pstatus_in_progress", ownerId: admin.id, startDate: inDays(-20), endDate: inDays(70), estimatedHours: 320 }, admin);
  await addMilestone(project.id, "Inventory and ordering", inDays(10), admin);
  const m = await db.projectMilestone.findFirstOrThrow({ where: { projectId: project.id } });
  await saveProjectTask(project.id, null, { title: "Audit old laptops", milestoneId: m.id, ownerId: admin.id, dueDate: inDays(5), percent: 60, estimatedHours: 16 }, admin);
  await saveProjectTask(project.id, null, { title: "Raise the purchase order", milestoneId: m.id, dueDate: inDays(10), estimatedHours: 4 }, admin);

  // Assets and CIs.
  const products = await db.product.findMany({ select: { id: true, name: true } });
  const product = (n: string) => products.find((p) => p.name === n)?.id ?? products[0]!.id;
  for (const [name, prod, serial, user] of [
    ["E2E Shot Laptop for the requester", "Standard business laptop 14-inch", "E2E-SHOT-01", requesterRow.id],
    ["E2E Shot Spare laptop", "Standard business laptop 14-inch", "E2E-SHOT-02", null],
    ["E2E Shot Meeting room monitor", "27-inch monitor", "E2E-SHOT-03", null],
  ] as const) {
    await createAsset({ name, productId: product(prod), serialNumber: serial, userId: user, purchaseDate: inDays(-400), purchaseCost: 70000, usefulLifeMonths: 48 }, admin);
  }
  const ciTypes = await db.ciType.findMany({ select: { id: true, name: true } });
  const ciType = (n: string) => ciTypes.find((t) => t.name === n)?.id ?? ciTypes[0]!.id;
  const app = await saveCi(null, { name: "E2E Shot CRM application", ciTypeId: ciType("Application"), description: "Customer relationship management." }, admin);
  const dbCi = await saveCi(null, { name: "E2E Shot CRM database", ciTypeId: ciType("Database CI"), description: "Production database of the CRM." }, admin);
  const relType = await db.relationshipType.findFirst({ where: { name: "depends on" } });
  if (relType) await addRelationship(app.id, dbCi.id, relType.id, admin);

  // An order and a contract.
  const vendor = await db.vendor.findFirst();
  await savePurchase(null, { title: "E2E Shot Laptops batch 1", vendorId: vendor?.id ?? null, ownerId: admin.id, expectedAt: inDays(21), lines: [{ productId: product("Standard business laptop 14-inch"), description: "Standard business laptop 14-inch", quantity: 10, unitPrice: 70000, taxRate: 18 }] }, admin);
  // A published article and announcements for the portal.
  await createSolution({ title: "E2E Shot Connect to the office Wi-Fi", content: "Choose SVNT-Staff, sign in with your network account, and accept the certificate.", keywords: "wifi, wireless", isPublic: true } as never, admin, { submit: true, canApprove: true });
  await db.announcement.create({ data: { title: "E2E Shot Wi-Fi maintenance on Saturday", body: "The office Wi-Fi is down from 22:00 to 23:00 on Saturday.", access: "PUBLIC", createdById: admin.id } });
  await db.announcement.create({ data: { title: "E2E Shot New laptops arrive next week", body: "Laptop refresh starts on Monday; your IT contact will book a slot.", access: "PUBLIC", createdById: admin.id } });
  await saveContract(null, { name: "E2E Shot Server support 2026", description: "Next-business-day on-site support.", vendorId: vendor?.id ?? null, ownerId: admin.id, startDate: inDays(-300), endDate: inDays(65), value: 240000, notifyDaysBefore: 30 }, admin);
}

main()
  .then(() => db.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await db.$disconnect();
    process.exit(1);
  });
