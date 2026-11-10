// Phase 169: rich text. The formatting is cleaned when it is saved, kept only while its text is
// the stored text, cleared by the database when any other path writes the plain text, carried
// by a reply into the requester's mail, and by an approved revision into the published article.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { richFromHtml } from "@/lib/rich-text/sanitize";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { createSolution, decideRevision, updateSolution } from "@/lib/solutions/service";

const MARK = "@p169.int.test";
const P = "INTP169 ";
let requester: Actor;
let tech: Actor;
let approver: Actor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const sols = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const entityIds = [...reqs.map((r) => r.id), ...sols.map((s) => s.id)];
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: entityIds } }, { subject: { contains: P } }] } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: entityIds } }, { actorId: { in: ids } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.announcement.deleteMany({ where: { title: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const r = await db.user.create({ data: { email: `req${MARK}`, name: "P169 Requester" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P169 Tech", userType: "TECHNICIAN" } });
  const a = await db.user.create({ data: { email: `approver${MARK}`, name: "P169 Approver", userType: "TECHNICIAN" } });
  requester = { id: r.id, name: r.name, type: "user" };
  tech = { id: t.id, name: t.name, type: "user" };
  approver = { id: a.id, name: a.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What the editor would post: its HTML, and the text the server derives from it. */
const editor = (html: string) => richFromHtml(html);

describe("a request's description and resolution", () => {
  it("are saved cleaned, with a plain text that search and conditions read", async () => {
    const posted = editor('<p>Printer <strong>jams</strong> on floor 2.</p><ol><li><p>Restarted</p></li></ol><p><a href="javascript:alert(1)">see</a><img src=x onerror=alert(1)></p>');
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, description: posted.text, requesterId: requester.id! }, tech, { html: { description: posted.html } });
    const row = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.description).toBe("Printer jams on floor 2.\n\n1. Restarted\n\nsee");
    expect(row.descriptionHtml).toBe('<p>Printer <strong>jams</strong> on floor 2.</p><ol><li><p>Restarted</p></li></ol><p><a rel="noopener noreferrer nofollow" target="_blank">see</a></p>');
    expect(row.descriptionHtml).not.toMatch(/javascript|onerror|<img/);
  });

  it("keep a change of formatting alone, and drop formatting whose words are not the stored ones", async () => {
    const first = editor("<p>Screen flickers</p>");
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Screen`, description: first.text, requesterId: requester.id! }, tech, { html: { description: first.html } });
    // Same words, now in bold: only the formatting changed, and it is saved.
    const bold = editor("<p><strong>Screen flickers</strong></p>");
    await updateRequest(r.id, { description: bold.text }, tech, { html: { description: bold.html } });
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).descriptionHtml).toBe("<p><strong>Screen flickers</strong></p>");
    // Formatting for other words than the description (a rule set another text): the plain text wins.
    await updateRequest(r.id, { description: "Screen flickers after lunch" }, tech, { html: { description: bold.html } });
    const row = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.description).toBe("Screen flickers after lunch");
    expect(row.descriptionHtml).toBeNull();
  });

  it("lose their formatting when another path writes the plain text, whatever the path", async () => {
    const posted = editor("<p><em>Old</em> text</p>");
    const make = async (subject: string) =>
      (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, description: posted.text, resolution: posted.text, requesterId: requester.id! }, tech, { html: { description: posted.html, resolution: posted.html } })).id;
    // The service without the editor (inbound mail, email commands, business rules, bulk edits).
    const a = await make("service");
    await updateRequest(a, { description: "New text by mail" }, tech);
    expect((await db.request.findUniqueOrThrow({ where: { id: a } })).descriptionHtml).toBeNull();
    // Prisma straight, and raw SQL: the database trigger clears it either way.
    const b = await make("prisma");
    await db.request.update({ where: { id: b }, data: { resolution: "Fixed by hand" } });
    const rowB = await db.request.findUniqueOrThrow({ where: { id: b } });
    expect(rowB.resolutionHtml).toBeNull();
    expect(rowB.descriptionHtml).toBe(posted.html);
    const c = await make("sql");
    await db.$executeRaw`UPDATE "Request" SET "description" = 'Changed in SQL' WHERE id = ${c}`;
    expect((await db.request.findUniqueOrThrow({ where: { id: c } })).descriptionHtml).toBeNull();
    // Writing the same text again (any other edit of the request) keeps it.
    const d = await make("same");
    await updateRequest(d, { description: posted.text }, tech);
    await db.request.update({ where: { id: d }, data: { subject: `${P}same, renamed` } });
    expect((await db.request.findUniqueOrThrow({ where: { id: d } })).descriptionHtml).toBe(posted.html);
  });
});

describe("a formatted reply", () => {
  it("is kept on the conversation and reaches the requester's mail with its formatting", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Reply mail`, description: "Mail please", requesterId: requester.id! }, tech);
    const posted = editor('<p>Please <strong>restart</strong>:</p><ul><li><p>Hold the button</p></li></ul><p><a href="https://example.com/kb">Guide</a></p>');
    const comment = await addComment(r.id, { kind: "REPLY", body: posted.text, bodyHtml: posted.html }, tech);
    expect(comment.bodyHtml).toBe(posted.html);
    expect(comment.body).toBe("Please restart:\n\n- Hold the button\n\nGuide (https://example.com/kb)");
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: r.id, toAddresses: { has: `req${MARK}` } }, orderBy: { createdAt: "desc" } });
    expect(mail.htmlBody).toContain("<strong>restart</strong>");
    expect(mail.htmlBody).toContain("<li><p>Hold the button</p></li>");
    expect(mail.textBody).toContain("Please restart:\n\n- Hold the button");
    expect(mail.textBody).not.toContain("<strong>");
  });

  it("keeps no formatting that does not match its text, and a plain message stays plain", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Plain reply`, requesterId: requester.id! }, tech);
    const mismatch = await addComment(r.id, { kind: "NOTE", body: "Something else", bodyHtml: "<p><strong>Not this</strong></p>" }, tech);
    expect(mismatch.bodyHtml).toBeNull();
    const plain = await addComment(r.id, { kind: "REQUESTER_MESSAGE", body: "Thanks" }, requester);
    expect(plain.bodyHtml).toBeNull();
    // A later write of the body alone clears its formatting (database trigger).
    const formatted = editor("<p><em>Draft</em></p>");
    const c = await addComment(r.id, { kind: "NOTE", body: formatted.text, bodyHtml: formatted.html }, tech);
    await db.requestComment.update({ where: { id: c.id }, data: { body: "Rewritten" } });
    expect((await db.requestComment.findUniqueOrThrow({ where: { id: c.id } })).bodyHtml).toBeNull();
  });
});

describe("a solution's formatting", () => {
  it("is part of the versioned text: a revision carries it and approving it publishes it", async () => {
    const first = editor("<p>Open <strong>Settings</strong>.</p>");
    const s = await createSolution({ title: `${P}Reset the token`, content: first.text, contentHtml: first.html, isPublic: true }, approver, { submit: true, canApprove: true });
    expect(s.contentHtml).toBe(first.html);
    expect(s.status).toBe("APPROVED");
    // An author who cannot approve proposes a change of formatting only: it waits as a revision.
    const steps = editor("<p>Open <strong>Settings</strong>.</p>");
    const reformatted = editor("<ol><li><p>Open <strong>Settings</strong>.</p></li></ol>");
    expect(steps.text).not.toBe(reformatted.text);
    const out = await updateSolution(s.id, { title: s.title, content: reformatted.text, contentHtml: reformatted.html, isPublic: true }, tech);
    expect(out.pendingRevision).toBe(true);
    const live = await db.solution.findUniqueOrThrow({ where: { id: s.id } });
    expect(live.contentHtml).toBe(first.html);
    const pending = await db.solutionRevision.findFirstOrThrow({ where: { solutionId: s.id, status: "PENDING" } });
    expect(pending.contentHtml).toBe(reformatted.html);
    await decideRevision(pending.id, "APPROVED", null, approver);
    const published = await db.solution.findUniqueOrThrow({ where: { id: s.id } });
    expect(published.content).toBe("1. Open Settings.");
    expect(published.contentHtml).toBe(reformatted.html);
  });

  it("stays while a caller without the editor saves the same text, and goes when the text changes", async () => {
    const posted = editor("<p><em>Clear</em> the cache</p>");
    const s = await createSolution({ title: `${P}Cache`, content: posted.text, contentHtml: posted.html }, tech);
    await updateSolution(s.id, { title: s.title, content: posted.text }, tech);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).contentHtml).toBe(posted.html);
    await updateSolution(s.id, { title: s.title, content: "Clear the cache, then sign in again" }, tech);
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).contentHtml).toBeNull();
    // Raw writes are covered by the database as for requests.
    await db.solution.update({ where: { id: s.id }, data: { contentHtml: "<p>x</p>", content: "x" } });
    await db.solution.update({ where: { id: s.id }, data: { content: "y" } });
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).contentHtml).toBeNull();
  });
});

describe("an announcement's formatting", () => {
  it("goes when its message is rewritten, and stays through other edits", async () => {
    const a = await db.announcement.create({ data: { title: `${P}Outage`, body: "Down tonight", bodyHtml: "<p><strong>Down</strong> tonight</p>", startsAt: new Date() } });
    await db.announcement.update({ where: { id: a.id }, data: { title: `${P}Outage, moved` } });
    expect((await db.announcement.findUniqueOrThrow({ where: { id: a.id } })).bodyHtml).toBe("<p><strong>Down</strong> tonight</p>");
    await db.announcement.update({ where: { id: a.id }, data: { body: "Down tomorrow" } });
    expect((await db.announcement.findUniqueOrThrow({ where: { id: a.id } })).bodyHtml).toBeNull();
  });
});
