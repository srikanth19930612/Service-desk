// Phase 281: a service request's answers are edited on forms that ask the template's current
// questions (the console's Resources, the portal's edit form). Saving replaced every stored answer
// with those given, so an answer to a question taken off the template since (or re-added under a new
// id) was dropped. Such answers now stay, and are not recorded as removed.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseQuestions, readAnswers, withUnaskedAnswers } from "@/lib/requests/catalog";
import { updateResources } from "@/lib/requests/resources";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";

const MARK = "@p281.int.test";
const P = "INTP281 ";
let tech: Actor;
let requester: Actor;
let templateId = "";

const ASKED = [
  { id: "model", label: "Model", type: "TEXT", required: true },
  { id: "why", label: "Justification", type: "TEXT", required: false },
];
const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.append(`q_${k}`, v);
  return f;
};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P281 Tech", userType: "TECHNICIAN" } });
  const r = await db.user.create({ data: { email: `req${MARK}`, name: "P281 Requester" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requester = { id: r.id, name: r.name, type: "user" };
  templateId = (await db.requestTemplate.create({ data: { name: `${P}Laptop`, kind: "SERVICE_REQUEST", questions: [...ASKED, { id: "cc", label: "Cost centre", type: "TEXT", required: false }] } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** A request answered with all three questions, after which "Cost centre" is taken off the template. */
async function raised(subject: string) {
  await db.requestTemplate.update({ where: { id: templateId }, data: { questions: [...ASKED, { id: "cc", label: "Cost centre", type: "TEXT", required: false }] } });
  const r = await createRequest({ kind: "SERVICE_REQUEST", templateId, subject: `${P}${subject}`, requesterId: requester.id! }, tech, {
    source: "console",
    answers: [
      { id: "model", label: "Model", value: "Small" },
      { id: "why", label: "Justification", value: "New starter" },
      { id: "cc", label: "Cost centre", value: "CC-9" },
    ],
  });
  await db.requestTemplate.update({ where: { id: templateId }, data: { questions: ASKED } });
  return r.id;
}
const answersOf = async (id: string) => (await db.request.findUniqueOrThrow({ where: { id } })).answers;
const historyLabels = async (id: string) =>
  (await db.auditLog.findMany({ where: { entityId: id, action: { in: ["request.resources_updated", "request.updated"] } } })).flatMap((e) => ((e.changes as { changes?: { label: string }[] } | null)?.changes ?? []).map((c) => c.label));

describe("a service request's answers edited after a question was taken off its template", () => {
  it("keep the answer to that question when the Resources are saved", async () => {
    const id = await raised("resources");
    expect(await updateResources(id, form({ model: "Large", why: "New starter" }), tech)).toEqual({ changed: 1, restarted: false });
    expect(await answersOf(id)).toEqual([
      { id: "model", label: "Model", value: "Large" },
      { id: "why", label: "Justification", value: "New starter" },
      { id: "cc", label: "Cost centre", value: "CC-9" },
    ]);
    // Clearing an answer still asked removes it; the other stays.
    await updateResources(id, form({ model: "Large" }), tech);
    expect(await answersOf(id)).toEqual([
      { id: "model", label: "Model", value: "Large" },
      { id: "cc", label: "Cost centre", value: "CC-9" },
    ]);
    expect(await historyLabels(id)).not.toContain("Cost centre");
  });

  it("keep it when the requester edits the request in the portal, with nothing recorded for it", async () => {
    const id = await raised("portal");
    // What the portal's edit action does: read the answers to the questions asked, then keep the rest.
    const questions = parseQuestions(ASKED);
    const { answers: given } = readAnswers(questions, form({ model: "Large", why: "New starter" }));
    const answers = withUnaskedAnswers(await answersOf(id), given, questions);
    await updateRequest(id, {}, requester, { reason: "Edited by the requester", audience: "portal", answers });
    expect(await answersOf(id)).toEqual([
      { id: "model", label: "Model", value: "Large" },
      { id: "why", label: "Justification", value: "New starter" },
      { id: "cc", label: "Cost centre", value: "CC-9" },
    ]);
    expect(await historyLabels(id)).toEqual(["Model"]);
  });

  it("(as before, without keeping them) lost the answer and recorded it as removed", async () => {
    const id = await raised("unkept");
    const questions = parseQuestions(ASKED);
    const { answers } = readAnswers(questions, form({ model: "Small", why: "New starter" }));
    await updateRequest(id, {}, requester, { reason: "Edited by the requester", audience: "portal", answers });
    expect((await answersOf(id)) as unknown[]).toHaveLength(2);
    expect(await historyLabels(id)).toEqual(["Cost centre"]);
  });
});
