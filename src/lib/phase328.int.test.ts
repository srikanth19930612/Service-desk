// Phase 328: a service request's answers are changed in two places, the requester's edit form in
// the portal and the console's Edit resources. Each page sends every answer it shows, so a page
// opened before the other side's change put the old answer back: the portal compared its answers
// only after the Phase 276 check, and the resources form had no check at all. Both now refuse a save
// that would change an answer someone changed after the page was drawn, naming the change, unless
// the person saves anyway. The resources save records its answers as the portal does ("answer.<id>"),
// so a question named like a request field is not taken for that field.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { parseQuestions, readAnswers, withUnaskedAnswers } from "@/lib/requests/catalog";
import { DEFAULT_REQUESTER_LAYOUT, requesterEditable } from "@/lib/requests/form-layout";
import { updateResources } from "@/lib/requests/resources";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p328.int.test";
const P = "INTP328 ";
let tech: Actor;
let other: Actor;
let requester: Actor;
let templateId = "";

const ASKED = [
  { id: "model", label: "Laptop model", type: "TEXT", required: true },
  { id: "why", label: "Justification", type: "TEXT", required: false },
];
const SUBJECT_Q = { id: "subject", label: "Subject of the training", type: "TEXT", required: false };
const REFUSED = "This request was changed after you opened this page. Saving would replace those changes with the values here.";

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(`q_${k}`, v);
  return f;
};

async function cleanup() {
  const ids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const reqs = (await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs } } });
  await db.request.deleteMany({ where: { id: { in: reqs } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const make = async (key: string, name: string, userType: "TECHNICIAN" | "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType } });
    return { id: u.id, name: u.name, type: "user" } as Actor;
  };
  tech = await make("tech", "P328 Tech", "TECHNICIAN");
  other = await make("other", "P328 Other", "TECHNICIAN");
  requester = await make("req", "P328 Requester", "REQUESTER");
  templateId = (await db.requestTemplate.create({ data: { name: `${P}Laptop`, kind: "SERVICE_REQUEST", questions: ASKED } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const tick = () => new Promise((r) => setTimeout(r, 5));
const read = (id: string) => db.request.findUniqueOrThrow({ where: { id } });
const valueOf = async (id: string, qid: string) => ((await read(id)).answers as { id: string; value: string }[]).find((a) => a.id === qid)?.value;

/** A service request answered on the template's questions, and a page's mark drawn now. */
async function raised(name: string, questions: typeof ASKED = ASKED) {
  await db.requestTemplate.update({ where: { id: templateId }, data: { questions } });
  const answers = questions.map((q) => ({ id: q.id, label: q.label, value: q.id === "model" ? "Small" : `${q.label} given` }));
  const { id } = await createRequest({ kind: "SERVICE_REQUEST", templateId, subject: `${P}${name}`, description: "For a new starter", requesterId: requester.id! }, requester, { source: "portal", answers });
  const seen = await seenMark("Request", id);
  const r = await read(id);
  return { id, seen, page: { subject: r.subject, description: r.description } };
}

/** What portalEdit does with the answers it is posted: the questions asked, then the rest kept. */
async function portal(id: string, posted: Record<string, string>, fields: { subject: string; description: string | null }, opts: { unseenSince?: Date } = {}) {
  const r = await read(id);
  const tpl = await db.requestTemplate.findUniqueOrThrow({ where: { id: templateId } });
  const questions = parseQuestions(tpl.questions);
  const { answers: given } = readAnswers(questions, form(posted));
  return updateRequest(id, { customFields: {}, subject: fields.subject, description: fields.description ?? undefined }, requester, {
    reason: "Edited by the requester",
    audience: "portal",
    form: true,
    portalFields: requesterEditable(DEFAULT_REQUESTER_LAYOUT),
    answers: withUnaskedAnswers(r.answers, given, questions),
    ...(opts.unseenSince ? { unseenSince: opts.unseenSince, zone: "UTC" } : {}),
  });
}

describe("the portal's edit form opened before a technician changed an answer", () => {
  it("is refused when it would put the old answer back, naming the change; nothing is saved", async () => {
    const { id, seen, page } = await raised("portal refused");
    await tick();
    await updateResources(id, form({ model: "Large", why: "Justification given" }), tech);
    await expect(portal(id, { model: "Small", why: "Justification given" }, { subject: page.subject, description: "Mine" }, { unseenSince: seen })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: [expect.stringMatching(/^Laptop model: changed to Large by P328 Tech, .+\.$/)] },
    });
    expect(await valueOf(id, "model")).toBe("Large");
    expect((await read(id)).description).toBe("For a new starter");
  });

  it("saves anyway when asked, putting the requester's answer back", async () => {
    const { id, page } = await raised("portal anyway");
    await tick();
    await updateResources(id, form({ model: "Large", why: "Justification given" }), tech);
    await portal(id, { model: "Small", why: "Justification given" }, { subject: page.subject, description: "Mine" });
    expect(await valueOf(id, "model")).toBe("Small");
  });

  it("saves when the requester gives the technician's new answer, or changes only another one", async () => {
    const { id, seen, page } = await raised("portal same");
    await tick();
    await updateResources(id, form({ model: "Large", why: "Justification given" }), tech);
    await portal(id, { model: "Large", why: "Moving desks" }, { subject: page.subject, description: "Mine" }, { unseenSince: seen });
    expect(await valueOf(id, "model")).toBe("Large");
    expect(await valueOf(id, "why")).toBe("Moving desks");
  });

  it("saves when the answer changed since is to a question taken off the template (the form does not send it)", async () => {
    const withCc = [...ASKED, { id: "cc", label: "Cost centre", type: "TEXT", required: false }];
    const { id, seen, page } = await raised("portal unasked", withCc);
    await tick();
    await updateResources(id, form({ model: "Small", why: "Justification given", cc: "CC-42" }), tech);
    await db.requestTemplate.update({ where: { id: templateId }, data: { questions: ASKED } });
    await portal(id, { model: "Medium", why: "Justification given" }, { subject: page.subject, description: "Mine" }, { unseenSince: seen });
    expect(await valueOf(id, "model")).toBe("Medium");
    expect(await valueOf(id, "cc")).toBe("CC-42");
  });
});

describe("the console's Edit resources opened before someone else changed an answer", () => {
  it("is refused when the requester changed the answer in the portal; nothing is saved", async () => {
    const { id, seen, page } = await raised("resources after portal");
    await tick();
    await portal(id, { model: "Medium", why: "Justification given" }, { subject: page.subject, description: page.description });
    await expect(updateResources(id, form({ model: "Large", why: "Justification given" }), tech, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      message: REFUSED,
      fieldErrors: { overwrite: [expect.stringMatching(/^Laptop model: changed to Medium by P328 Requester, .+\.$/)] },
    });
    expect(await valueOf(id, "model")).toBe("Medium");
  });

  it("is refused when another technician changed it, also for an answer the page only sends back", async () => {
    const { id, seen } = await raised("resources after resources");
    await tick();
    await updateResources(id, form({ model: "Small", why: "Budget approved" }), other);
    // This page changes the model only, but sends the old justification with it.
    await expect(updateResources(id, form({ model: "Large", why: "Justification given" }), tech, { unseenSince: seen, zone: "UTC" })).rejects.toMatchObject({
      fieldErrors: { overwrite: [expect.stringMatching(/^Justification: changed to Budget approved by P328 Other, /)] },
    });
    expect(await valueOf(id, "why")).toBe("Budget approved");
    expect(await valueOf(id, "model")).toBe("Small");
  });

  it("saves when what changed since is not an answer, and saves anyway when asked", async () => {
    const { id, seen } = await raised("resources other field");
    await tick();
    await updateRequest(id, { subject: `${P}resources other field, renamed` }, other);
    expect(await updateResources(id, form({ model: "Large", why: "Justification given" }), tech, { unseenSince: seen, zone: "UTC" })).toEqual({ changed: 1, restarted: false });
    await tick();
    const later = await seenMark("Request", id);
    await tick();
    await updateResources(id, form({ model: "Medium", why: "Justification given" }), other);
    await expect(updateResources(id, form({ model: "Large", why: "Justification given" }), tech, { unseenSince: later, zone: "UTC" })).rejects.toMatchObject({ message: REFUSED });
    // Save anyway: no mark.
    await updateResources(id, form({ model: "Large", why: "Justification given" }), tech);
    expect(await valueOf(id, "model")).toBe("Large");
  });
});

describe("the resources' history", () => {
  it("records each answer under its own field, so a question named like a request field is not taken for it", async () => {
    const { id, seen, page } = await raised("history", [...ASKED, SUBJECT_Q]);
    await tick();
    await updateResources(id, form({ model: "Small", why: "Justification given", subject: "Fire safety" }), tech);
    const entry = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "request.resources_updated" } });
    expect((entry.changes as { changes: { field: string }[] }).changes.map((c) => c.field)).toEqual(["answer.subject"]);
    // The console's edit page, opened before, renames the request: the answer's change is no reason to refuse it.
    await updateRequest(id, { subject: `${page.subject} (renamed)` }, other, { unseenSince: seen, zone: "UTC" });
    expect((await read(id)).subject).toBe(`${page.subject} (renamed)`);
  });
});
