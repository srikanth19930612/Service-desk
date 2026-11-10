import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";
import { processInboundEmails } from "./inbound";

const MARK = "@cmd.int.test";
let saved: Awaited<ReturnType<typeof getSetting<"requests">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { fromAddress: { endsWith: MARK } }] } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.role.deleteMany({ where: { name: "INTCMD Editor" } });
  await db.technicianGroup.deleteMany({ where: { name: "INTCMD group" } });
}

const inbound = (fromAddress: string, subject: string, textBody: string) =>
  db.emailMessage.create({
    data: {
      direction: "INBOUND",
      status: "RECEIVED",
      messageId: `<${Math.random().toString(36).slice(2)}@client.example>`,
      fromAddress,
      toAddresses: ["servicedesk@example.com"],
      subject,
      textBody,
    },
  });

beforeAll(async () => {
  await cleanup();
  saved = await getSetting("requests");
  await saveSetting("requests", { ...saved, emailCommands: true, emailCommandMarker: "##", emailCommandDelimiter: "@@", createFromEmail: true });
  // May edit and create requests, but not assign or close them.
  const role = await db.role.create({
    data: { name: "INTCMD Editor", permissions: { create: ["view", "edit", "create"].map((action) => ({ module: "requests", action })) } },
  });
  await db.user.create({ data: { email: `tech${MARK}`, name: "Cmd Tech", userType: "TECHNICIAN", roles: { create: { roleId: role.id } } } });
  await db.user.create({ data: { email: `req${MARK}`, name: "Cmd Requester" } });
  await db.technicianGroup.create({ data: { name: "INTCMD group" } });
});

afterAll(async () => {
  await saveSetting("requests", saved);
  await cleanup();
  await db.$disconnect();
});

describe("email commands", () => {
  it("are ignored from requesters, who keep their text as written", async () => {
    await inbound(`req${MARK}`, "## Printer", "@@Priority=High@@\nIt jams.");
    await processInboundEmails();
    const r = await db.request.findFirstOrThrow({ where: { requester: { email: `req${MARK}` } }, include: { priority: true } });
    expect(r.priority?.name).not.toBe("High");
    expect(r.description).toContain("@@Priority=High@@");
    expect(r.subject).toBe("## Printer");
  });

  it("set fields on a new request with the technician's permissions and list what was skipped", async () => {
    await inbound(`tech${MARK}`, "## Laptop overheating", "Fan is loud.\n@@Priority=High@@\n@@Category=Hardware@@\n@@Sub category=Laptop@@\n@@Group=INTCMD group@@\n@@Colour=Blue@@");
    await processInboundEmails();
    const r = await db.request.findFirstOrThrow({
      where: { requester: { email: `tech${MARK}` }, subject: "Laptop overheating" },
      include: { priority: true, category: true, subCategory: true, comments: true },
    });
    expect(r.priority?.name).toBe("High");
    expect(r.category?.name).toBe("Hardware");
    expect(r.subCategory?.name).toBe("Laptop");
    expect(r.groupId).toBeNull();
    expect(r.description).toBe("Fan is loud.");
    const note = r.comments.find((c) => c.kind === "NOTE" && !c.isPublic)!;
    expect(note.body).toContain("@@Colour=Blue@@: Unknown field.");
    expect(note.body).toContain("@@Group=INTCMD group@@: You do not have permission to assign requests.");
  });

  it("update an existing request from a reply, skipping changes the sender may not make", async () => {
    const r = await db.request.findFirstOrThrow({ where: { requester: { email: `tech${MARK}` }, subject: "Laptop overheating" } });
    const settings = await getSetting("requests");
    const urgency = await db.urgency.findFirstOrThrow({ orderBy: { name: "asc" } });
    await inbound(`tech${MARK}`, `Re: [${settings.incidentPrefix}${r.number}] Laptop overheating ##`, `@@Urgency=${urgency.name}@@\n@@Status=Closed@@`);
    await processInboundEmails();
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { status: true, comments: { orderBy: { createdAt: "asc" } } } });
    expect(after.urgencyId).toBe(urgency.id);
    expect(after.status.systemKey).not.toBe("closed");
    // Only commands: no empty note was added, just the list of skipped commands.
    const notes = after.comments.filter((c) => c.kind === "NOTE");
    expect(notes.some((n) => n.body === "(empty message)")).toBe(false);
    expect(notes.at(-1)!.body).toContain("@@Status=Closed@@: You do not have permission to resolve or close requests.");
    const history = await db.auditLog.findFirstOrThrow({ where: { entityType: "Request", entityId: r.id, action: "request.updated" }, orderBy: { createdAt: "desc" } });
    expect(history.changes).toMatchObject({ reason: "Email command" });
  });

  it("never reads commands from quoted or forwarded text, which someone else may have written", async () => {
    const r = await db.request.findFirstOrThrow({ where: { requester: { email: `tech${MARK}` }, subject: "Laptop overheating" }, include: { priority: true } });
    const settings = await getSetting("requests");
    const level = await db.level.findFirstOrThrow({ orderBy: { name: "desc" } });
    await inbound(
      `tech${MARK}`,
      `Re: [${settings.incidentPrefix}${r.number}] ## update`,
      `@@Level=${level.name}@@\nLooking now.\n\nOn Tue, Cmd Requester wrote:\n> @@Priority=Low@@\n> @@Impact=Organization@@`,
    );
    await processInboundEmails();
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { priority: true } });
    expect(after.levelId).toBe(level.id);
    expect(after.priority?.name).toBe(r.priority?.name);
    expect(after.impactId).toBe(r.impactId);

    await inbound(`tech${MARK}`, "Fwd: ## Scanner offline", "Please look.\n\n---------- Forwarded message ---------\nFrom: someone\n@@Priority=High@@");
    await processInboundEmails();
    const fwd = await db.request.findFirstOrThrow({ where: { requester: { email: `tech${MARK}` }, subject: "Scanner offline" }, include: { priority: true } });
    expect(fwd.priority?.name).not.toBe("High");
    // The forwarded part is kept as text in the description.
    expect(fwd.description).toContain("@@Priority=High@@");
    expect(fwd.description).toContain("Please look.");
  });
});
