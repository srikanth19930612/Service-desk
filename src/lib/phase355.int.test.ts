// Phase 355: a requester prints a solution from the portal. The portal's solution page and its
// printable copy read the article through one function, so these check that function: who gets the
// article, who gets nothing, and that the printable copy carries only what a requester is shown.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { loadPortalSolution, loadPortalSolutionPrint } from "@/lib/portal-solution";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";

const MARK = "@p355.int.test";
const P = "INTP355 ";
const DAY = 86_400_000;
let ana = "";
let ben = "";
let tech = "";
/** Article numbers by name. */
const numbers: Record<string, number> = {};
let original: SettingValue<"solutions">;

async function cleanup() {
  await db.solution.deleteMany({ where: { title: { startsWith: P } } });
  await db.solutionTopic.deleteMany({ where: { name: { startsWith: P } } });
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  original = await getSetting("solutions");
  await saveSetting("solutions", { ...original, portalSearch: true });
  const person = async (local: string, userType: "REQUESTER" | "TECHNICIAN") => (await db.user.create({ data: { email: `${local}${MARK}`, name: `P355 ${local}`, userType } })).id;
  ana = await person("ana", "REQUESTER");
  ben = await person("ben", "REQUESTER");
  tech = await person("tech", "TECHNICIAN");
  const finance = await db.userGroup.create({ data: { name: `${P}Finance`, members: { create: { userId: ana } } } });
  const printing = await db.solutionTopic.create({ data: { name: `${P}Printing` } });
  const jams = await db.solutionTopic.create({ data: { name: `${P}Paper jams`, parentId: printing.id } });
  const make = async (key: string, data: Partial<Prisma.SolutionUncheckedCreateInput> = {}) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
    const s = await db.solution.create({
      data: { number: Number(nextval), title: `${P}${key}`, content: `${key} text`, status: "APPROVED", isPublic: true, authorId: tech, ...data },
    });
    numbers[key] = s.number;
    return s;
  };
  await make("jam", {
    topicId: jams.id,
    content: "Open tray 2 and pull the sheet out.",
    contentHtml: "<p>Open <strong>tray 2</strong> and pull the sheet out.</p>",
    keywords: ["p355keyword"],
    internalComments: "P355 internal: the vendor replaces tray 2 in March.",
    reviewComment: "P355 review remark",
    approvedById: tech,
    reviewAt: new Date(Date.now() + 30 * DAY),
    views: 41,
    attachments: {
      create: [
        { fileName: "tray-diagram.pdf", mimeType: "application/pdf", size: 10, storageKey: `p355/${Date.now()}-a` },
        { fileName: "model-list.txt", mimeType: "text/plain", size: 10, storageKey: `p355/${Date.now()}-b` },
      ],
    },
  });
  await make("loose");
  await make("draft", { status: "DRAFT" });
  await make("internal", { isPublic: false });
  await make("expired", { expiresAt: new Date(Date.now() - DAY) });
  await make("trashed", { isDeleted: true, deletedAt: new Date() });
  await make("finance", { userGroupIds: [finance.id] });
});

afterAll(async () => {
  await saveSetting("solutions", original);
  await cleanup();
  await db.$disconnect();
});

/** What the portal page and the printable copy each get for one address: found or not. */
async function both(userId: string, raw: unknown) {
  const [page, print] = await Promise.all([loadPortalSolution(userId, raw), loadPortalSolutionPrint(userId, raw)]);
  return [page !== null, print !== null];
}

describe("the printable copy of a portal solution", () => {
  it("holds what the portal's page shows a requester, and nothing else", async () => {
    const print = await loadPortalSolutionPrint(ana, String(numbers.jam));
    expect(print).not.toBeNull();
    const prefix = (await getSetting("solutions")).prefix;
    expect(Object.keys(print!).sort()).toEqual(["content", "contentHtml", "fileNames", "number", "reference", "title", "topicPath", "updatedAt"]);
    expect(print).toMatchObject({
      number: numbers.jam,
      reference: `${prefix}${numbers.jam}`,
      title: `${P}jam`,
      topicPath: `${P}Printing / ${P}Paper jams`,
      content: "Open tray 2 and pull the sheet out.",
      contentHtml: "<p>Open <strong>tray 2</strong> and pull the sheet out.</p>",
    });
    expect([...print!.fileNames].sort()).toEqual(["model-list.txt", "tray-diagram.pdf"]);
    // Nothing the desk keeps to itself travels with it: notes, keywords, the people, the status.
    const carried = JSON.stringify(print);
    for (const secret of ["P355 internal", "p355keyword", "P355 review remark", "P355 tech", tech, "APPROVED"]) expect(carried).not.toContain(secret);
  });

  it("is the same article the portal's page reads, with its reference and topic", async () => {
    const page = await loadPortalSolution(ana, String(numbers.jam));
    const print = await loadPortalSolutionPrint(ana, String(numbers.jam));
    expect(page!.solution.number).toBe(print!.number);
    expect(page!.reference).toBe(print!.reference);
    expect(page!.topicPath).toBe(print!.topicPath);
    expect(page!.solution.attachments.map((a) => a.fileName)).toEqual(print!.fileNames);
    // An article under no topic has none on paper either.
    expect((await loadPortalSolutionPrint(ana, String(numbers.loose)))!.topicPath).toBeNull();
  });

  it("does not count as a view", async () => {
    await loadPortalSolutionPrint(ana, String(numbers.jam));
    await loadPortalSolutionPrint(ben, String(numbers.jam));
    expect((await db.solution.findUniqueOrThrow({ where: { number: numbers.jam } })).views).toBe(41);
  });

  it("opens for exactly the people the portal's page opens for", async () => {
    // Published and public: every requester.
    expect(await both(ana, String(numbers.jam))).toEqual([true, true]);
    expect(await both(ben, String(numbers.jam))).toEqual([true, true]);
    // Not published, kept internal, past its expiry or in the trash: nobody, by its address either.
    for (const key of ["draft", "internal", "expired", "trashed"]) {
      expect(await both(ana, String(numbers[key])), key).toEqual([false, false]);
      expect(await both(ben, String(numbers[key])), key).toEqual([false, false]);
    }
    // Meant for a user group: its members only.
    expect(await both(ana, String(numbers.finance))).toEqual([true, true]);
    expect(await both(ben, String(numbers.finance))).toEqual([false, false]);
  });

  it("gives a technician reading in the portal the portal's rule, not the console's", async () => {
    expect(await both(tech, String(numbers.jam))).toEqual([true, true]);
    // The author of the draft still gets no portal copy of it, nor of the group's article.
    expect(await both(tech, String(numbers.draft))).toEqual([false, false]);
    expect(await both(tech, String(numbers.finance))).toEqual([false, false]);
  });

  it("answers nothing for an address that is not an article's", async () => {
    const last = (await db.solution.aggregate({ _max: { number: true } }))._max.number ?? 0;
    for (const raw of ["", "abc", "0", "-3", "1.5", "99999999999", String(last + 1000), `${numbers.jam} OR 1=1`, undefined, ["1"]]) {
      expect(await both(ana, raw), String(raw)).toEqual([false, false]);
    }
    // The reference itself is an address the portal's page takes, so the copy takes it too.
    expect(await both(ana, `SOL-${numbers.jam}`)).toEqual([true, true]);
  });

  it("closes with the knowledge base: nothing while it is hidden from requesters", async () => {
    await saveSetting("solutions", { ...original, portalSearch: false });
    try {
      expect(await both(ana, String(numbers.jam))).toEqual([false, false]);
      expect(await both(tech, String(numbers.jam))).toEqual([false, false]);
    } finally {
      await saveSetting("solutions", { ...original, portalSearch: true });
    }
    expect(await both(ana, String(numbers.jam))).toEqual([true, true]);
  });
});
