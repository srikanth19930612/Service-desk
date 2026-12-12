// Phase 361: help on request forms. A template's layouts may place text blocks among their fields
// (a heading, a note or both: no field, no value), and a template may carry a help card (a title and
// a body) shown with the portal's new-request form. Both are plain text with length limits the
// server enforces, and only someone who may manage request templates saves them.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { saveTemplate } from "@/app/(console)/admin/templates/actions";
import { submitPortalRequest } from "@/app/portal/actions";
import { hashToken } from "@/lib/auth/session-token";
import { db } from "@/lib/db";
import {
  customFieldsInBlock,
  DEFAULT_FORM_LAYOUT,
  DEFAULT_REQUESTER_LAYOUT,
  FORM_ITEMS,
  formLayoutFromForm,
  formLayoutOf,
  formLayoutToSave,
  isTextBlockKey,
  MAX_TEXT_BLOCKS,
  parseFormLayout,
  parseRequesterLayout,
  placedCustomKeys,
  readRequesterFields,
  readTextBlocks,
  requesterEditable,
  requesterLayoutOf,
  requesterShown,
  spareTextBlockIds,
  TEXT_BODY_MAX,
  TEXT_HEADING_MAX,
} from "@/lib/requests/form-layout";
import { parseFieldConfig } from "@/lib/requests/form-fields";
import { formRulesForPage } from "@/lib/requests/form-rules-page";
import { createRequest } from "@/lib/requests/service";
import { HELP_BODY_MAX, HELP_TITLE_MAX, helpCardOf, readHelpCard } from "@/lib/requests/template-help";
import { withUnlistedPlacements } from "@/lib/requests/template-kept";

// The actions read the signed-in person from the session cookie and leave by redirecting. Here the
// test hands over the cookie of a real session row, so the real permission check runs, and a
// redirect is thrown to be read.
const jar = vi.hoisted(() => ({ token: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "sd_session" && jar.token ? { name, value: jar.token } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const MARK = "@p361.int.test";
const P = "INTP361 ";
const tokens: Record<string, string> = {};
let admin = "";
let tech = "";
let requester = "";
const signedInAs = (key: "admin" | "tech" | "requester" | "nobody") => (jar.token = key === "nobody" ? "" : tokens[key]);

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const tids = (await db.requestTemplate.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((t) => t.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...tids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.requestTemplate.deleteMany({ where: { id: { in: tids } } });
  await db.session.deleteMany({ where: { userId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const administrator = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  // A technician who may work on requests and manage another part of Setup, but not request templates.
  const other = await db.role.create({ data: { name: `${P}No templates`, permissions: { create: [{ module: "requests", action: "view" }, { module: "admin.sla", action: "manage" }] } } });
  const make = async (key: "admin" | "tech" | "requester", name: string, userType: "TECHNICIAN" | "REQUESTER", roleId?: string) => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name, userType, ...(roleId ? { roles: { create: { roleId } } } : {}) } });
    tokens[key] = `p361-${key}-${u.id}`;
    await db.session.create({ data: { userId: u.id, tokenHash: hashToken(tokens[key]), expiresAt: new Date(Date.now() + 3_600_000) } });
    return u.id;
  };
  admin = await make("admin", "P361 Admin", "TECHNICIAN", administrator.id);
  tech = await make("tech", "P361 Tech", "TECHNICIAN", other.id);
  requester = await make("requester", "P361 Requester", "REQUESTER");
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** What a template page posts: the template's own fields, both designers arranged as the standard forms, then `extra`. */
function templateForm(name: string, extra: Record<string, string> = {}, opts: { designers?: boolean } = {}) {
  const f = new FormData();
  const base: Record<string, string> = { name, kind: "INCIDENT", description: "", showToRequester: "on", isActive: "on", editorField: "off", questions: "[]", approvalConfig: "[]", taskTemplates: "[]" };
  for (const [k, v] of Object.entries(base)) f.set(k, v);
  if (opts.designers !== false) {
    for (const [prefix, layout] of [["f", DEFAULT_FORM_LAYOUT], ["r", DEFAULT_REQUESTER_LAYOUT]] as const) {
      layout.sections.forEach((s, si) => {
        f.set(`${prefix}title_${si + 1}`, s.title);
        for (const column of ["left", "right"] as const) {
          s[column].forEach((k, i) => {
            f.set(`${prefix}section_${k}`, String(si + 1));
            f.set(`${prefix}column_${k}`, column);
            f.set(`${prefix}order_${k}`, String(i + 1));
          });
        }
      });
    }
  }
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
}
/** A text block's row in a designer ("f" or "r"): its words, and where it sits. */
const block = (prefix: "f" | "r", id: string, heading: string, body: string, at: { section?: string; column?: string; order?: string } = {}) => ({
  [`${prefix}heading_text.${id}`]: heading,
  [`${prefix}body_text.${id}`]: body,
  [`${prefix}section_text.${id}`]: at.section ?? "1",
  [`${prefix}column_text.${id}`]: at.column ?? "left",
  [`${prefix}order_text.${id}`]: at.order ?? "3",
});
const HELP = { helpTitle: "Before you ask", helpBody: "Check the cable first.\nThen tell us the asset tag." };
const save = (id: string | null, form: FormData) => saveTemplate(id, undefined, form);
const saved = (form: FormData, id: string | null = null) => expect(save(id, form)).rejects.toThrow("REDIRECT:/admin/templates");
const template = (name: string) => db.requestTemplate.findUniqueOrThrow({ where: { name } });
const getter = (o: Record<string, string>) => (name: string) => (name in o ? o[name] : null);
const allKeys = (l: { sections: { left: readonly string[]; right: readonly string[] }[] }) => l.sections.flatMap((s) => [...s.left, ...s.right]);

describe("text blocks in a stored layout", () => {
  const stored = {
    sections: [
      { title: "About you", left: ["subject", "text.note", "description"], right: ["text.side"] },
      { title: "", left: ["text.only"], right: [] },
    ],
    readOnly: [],
    texts: {
      note: { heading: "  Read this first  ", body: "Line one\r\nLine two\n\n  indented  " },
      side: { heading: "", body: "A note with no heading" },
      only: { heading: "Only a heading" },
      unplaced: { heading: "Nobody placed me", body: "x" },
    },
  };

  it("are kept where they were placed, with their words, in both layouts", () => {
    const view = parseRequesterLayout(stored)!;
    expect(view.sections[0].left.slice(0, 5)).toEqual(["requestFor", "editor", "subject", "text.note", "description"]);
    expect(view.sections[0].right).toEqual(["text.side"]);
    expect(view.sections[1].left[0]).toBe("text.only");
    // Words trimmed, line breaks kept as "\n"; a block that no section places is dropped.
    expect(view.texts).toEqual({
      note: { heading: "Read this first", body: "Line one\nLine two\n\n  indented" },
      side: { heading: "", body: "A note with no heading" },
      only: { heading: "Only a heading", body: "" },
    });
    const form = parseFormLayout(stored)!;
    expect(form.sections[0].left).toEqual(["subject", "text.note", "description"]);
    expect(form.texts).toEqual(view.texts);
    // Every field is still on the technicians' form, once: a block takes no field's place.
    expect(allKeys(form).filter((k) => !isTextBlockKey(k)).sort()).toEqual(FORM_ITEMS.map(([k]) => k as string).sort());
  });

  it("are no fields: nothing that lists a view's fields names them", () => {
    const view = requesterLayoutOf(stored);
    expect(requesterShown(view).some(isTextBlockKey)).toBe(false);
    expect(requesterEditable(view).some(isTextBlockKey)).toBe(false);
    expect(requesterShown(view)).toEqual(expect.arrayContaining(["subject", "description", "additional", "questions"]));
    expect(placedCustomKeys(view)).toEqual([]);
    expect(customFieldsInBlock([{ key: "note" }, { key: "side" }], view)).toHaveLength(2);
    // Something posted under a block's name is read by nobody.
    const { fields } = readRequesterFields(view, getter({ "text.note": "x", description: "Mine" }));
    expect(fields).toEqual({ description: "Mine" });
  });

  it("leave a layout without them exactly as it was", () => {
    const plain = { sections: [{ title: "", left: ["subject", "description"], right: [] }], readOnly: [] };
    expect(Object.keys(parseRequesterLayout(plain)!)).toEqual(["sections", "readOnly"]);
    expect(Object.keys(parseFormLayout(plain)!)).toEqual(["sections"]);
    expect(parseFormLayout(DEFAULT_FORM_LAYOUT)).toEqual(DEFAULT_FORM_LAYOUT);
    expect(parseRequesterLayout(DEFAULT_REQUESTER_LAYOUT)).toEqual(DEFAULT_REQUESTER_LAYOUT);
    // A key with no words, and words with no key, both come to nothing.
    expect(parseRequesterLayout({ ...plain, sections: [{ title: "", left: ["subject", "text.ghost", "description"], right: [] }] })).toEqual(parseRequesterLayout(plain));
    expect(parseRequesterLayout({ ...plain, texts: { a: { heading: "x", body: "y" } } })).toEqual(parseRequesterLayout(plain));
  });

  it("are rejected when over-long or malformed, without harming the fields", () => {
    const bad: Record<string, unknown> = {
      longhead: { heading: "h".repeat(TEXT_HEADING_MAX + 1), body: "x" },
      longbody: { heading: "x", body: "b".repeat(TEXT_BODY_MAX + 1) },
      empty: { heading: "  ", body: "\n" },
      number: { heading: 5, body: "x" },
      object: { heading: "x", body: { html: "<b>x</b>" } },
      list: ["x", "y"],
      string: "just text",
      nothing: null,
      twoline: { heading: "one\ntwo", body: "x" },
      ok: { heading: "h".repeat(TEXT_HEADING_MAX), body: "b".repeat(TEXT_BODY_MAX) },
    };
    const left = ["subject", ...Object.keys(bad).map((id) => `text.${id}`), "text.BAD", "text.has space", `text.${"x".repeat(13)}`, "text.", "text.ok", "description"];
    const view = parseRequesterLayout({ sections: [{ title: "", left, right: [] }], texts: { ...bad, BAD: { heading: "x", body: "y" }, "has space": { heading: "x", body: "y" } } })!;
    // Only the block at exactly the limits stays, once.
    expect(allKeys(view).filter(isTextBlockKey)).toEqual(["text.ok"]);
    expect(Object.keys(view.texts!)).toEqual(["ok"]);
    expect(view.sections[0].left).toEqual(["requestFor", "editor", "subject", "text.ok", "description", "additional", "questions"]);
  });

  it("cannot crash a reader, whatever a column holds", () => {
    const odd = [{ kind: "text", heading: "x", body: "y" }, 7, null, ["text.a"], true, "text.a", "nonsense", "subject"];
    for (const texts of [undefined, null, "x", 5, [], { a: null }, { a: 5 }]) {
      const json = { sections: [{ title: "", left: odd, right: odd }, null, "x"], readOnly: "no", texts };
      const view = parseRequesterLayout(json)!;
      expect(view.sections.map((s) => s.left)).toEqual([["requestFor", "editor", "subject"], [], ["additional", "questions"]]);
      expect(view.texts).toBeUndefined();
      expect(parseFormLayout(json)!.sections[0].left).toEqual(["subject"]);
      expect(parseFormLayout(json)!.texts).toBeUndefined();
    }
    expect(formLayoutOf({ sections: "x", texts: { a: { heading: "x", body: "y" } } })).toBe(DEFAULT_FORM_LAYOUT);
  });

  it("are at most ten to a layout", () => {
    const ids = Array.from({ length: MAX_TEXT_BLOCKS + 3 }, (_, i) => `b${i + 1}`);
    const view = parseRequesterLayout({ sections: [{ title: "", left: ["subject", ...ids.map((id) => `text.${id}`)], right: [] }], texts: Object.fromEntries(ids.map((id) => [id, { heading: id, body: "" }])) })!;
    expect(Object.keys(view.texts!)).toEqual(ids.slice(0, MAX_TEXT_BLOCKS));
    expect(spareTextBlockIds(view.texts, 2)).toEqual([]);
    expect(spareTextBlockIds(undefined, 2)).toEqual(["t1", "t2"]);
    expect(spareTextBlockIds({ t1: { heading: "x", body: "" }, t3: { heading: "x", body: "" } }, 2)).toEqual(["t2", "t4"]);
    expect(spareTextBlockIds(Object.fromEntries(ids.slice(0, MAX_TEXT_BLOCKS - 1).map((id) => [id, { heading: id, body: "" }])), 2)).toEqual(["t1"]);
  });

  it("stay with a layout that carries over an additional field the page did not list (Phase 287)", () => {
    const posted = parseFormLayout({ sections: [{ title: "", left: ["subject", "text.a"], right: [] }], texts: { a: { heading: "Kept", body: "" } } })!;
    const before = parseFormLayout({ sections: [{ title: "", left: ["subject"], right: ["cf.old"] }] })!;
    const out = withUnlistedPlacements(posted, DEFAULT_FORM_LAYOUT, before, [])!;
    expect(out.sections[0].right).toEqual(["cf.old"]);
    expect(out.texts).toEqual({ a: { heading: "Kept", body: "" } });
    expect(parseFormLayout(out)!.sections[0].left.slice(0, 2)).toEqual(["subject", "text.a"]);
  });
});

describe("text blocks posted by the template page", () => {
  it("are read with their words; removed and empty ones are left out", () => {
    const { texts, errors } = readTextBlocks(
      getter({
        ...block("r", "t1", "  Heading \r\n over two lines ", "One\r\nTwo  "),
        ...block("r", "t2", "", ""),
        ...block("r", "t3", "Going", "away"),
        "rremove_text.t3": "on",
        ...block("r", "t4", "", "Only a note", { section: "6" }),
        ...block("f", "t5", "The other designer's", "x"),
      }),
      "r",
      ["t1", "t2", "t3", "t4", "t1", "NOT AN ID"],
    );
    expect(errors).toEqual({});
    expect(texts).toEqual({ t1: { heading: "Heading over two lines", body: "One\nTwo" }, t4: { heading: "", body: "Only a note" } });
  });

  it("are refused when too long, with no section, or too many: nothing is cut short", () => {
    const long = readTextBlocks(getter({ ...block("f", "t1", "h".repeat(TEXT_HEADING_MAX + 1), "b".repeat(TEXT_BODY_MAX + 1)) }), "f", ["t1"]);
    expect(long.errors).toEqual({
      "fheading_text.t1": [`A text block's heading can be up to ${TEXT_HEADING_MAX} characters.`],
      "fbody_text.t1": [`A text block's text can be up to ${TEXT_BODY_MAX} characters.`],
    });
    expect(readTextBlocks(getter(block("f", "t1", "h".repeat(TEXT_HEADING_MAX), "b".repeat(TEXT_BODY_MAX))), "f", ["t1"]).errors).toEqual({});
    // Line breaks count once each, however the browser sent them.
    expect(readTextBlocks(getter(block("f", "t1", "", `${"b".repeat(TEXT_BODY_MAX - 2)}\r\nb`)), "f", ["t1"]).errors).toEqual({});
    for (const section of ["", "0", "7", "x", "1.5"]) {
      expect(readTextBlocks(getter(block("f", "t1", "Words", "", { section })), "f", ["t1"]).errors).toEqual({ "fsection_text.t1": ["Choose a section for this text block, or clear its text."] });
    }
    const ids = Array.from({ length: MAX_TEXT_BLOCKS + 1 }, (_, i) => `t${i + 1}`);
    const many = readTextBlocks(getter(Object.assign({}, ...ids.map((id) => block("f", id, id, "")))), "f", ids);
    expect(many.errors).toEqual({ [`fbody_text.t${MAX_TEXT_BLOCKS + 1}`]: [`A form can hold up to ${MAX_TEXT_BLOCKS} text blocks.`] });
  });

  it("take their place among the fields, and make the standard form a layout of its own", () => {
    const form = templateForm("x", block("f", "t1", "Read me", "", { section: "4", order: "1" }));
    const get = (name: string) => (typeof form.get(name) === "string" ? (form.get(name) as string) : null);
    const texts = readTextBlocks(get, "f", ["t1"]).texts;
    const layout = formLayoutFromForm(get, [], texts);
    // Order 1 ties with Subject; the block was listed after it, so it comes second.
    expect(layout.sections[3].left).toEqual(["subject", "text.t1", "description", "attachments"]);
    expect(formLayoutToSave(get, [], texts)).toEqual({ ...DEFAULT_FORM_LAYOUT, sections: layout.sections, texts: { t1: { heading: "Read me", body: "" } } });
    // Without the block the same page asks for the standard form, stored as none.
    expect(formLayoutToSave(get)).toBeNull();
  });
});

describe("a template's help card", () => {
  it("is both parts or none, each within its limit", () => {
    expect(readHelpCard(getter({ helpTitle: "  Title  ", helpBody: " One\r\nTwo " }))).toEqual({ card: { title: "Title", body: "One\nTwo" }, errors: {} });
    expect(readHelpCard(getter({ helpTitle: " ", helpBody: "" }))).toEqual({ card: null, errors: {} });
    // A page that posts neither field leaves the stored card alone.
    expect(readHelpCard(getter({}))).toEqual({ card: undefined, errors: {} });
    expect(readHelpCard(getter({ helpTitle: "Title", helpBody: "" })).errors).toEqual({ helpBody: ["Write the help card's text, or clear its title."] });
    expect(readHelpCard(getter({ helpTitle: "", helpBody: "Text" })).errors).toEqual({ helpTitle: ["Give the help card a title, or clear its text."] });
    expect(readHelpCard(getter({ helpTitle: "t".repeat(HELP_TITLE_MAX), helpBody: "b".repeat(HELP_BODY_MAX) })).errors).toEqual({});
    expect(readHelpCard(getter({ helpTitle: "t".repeat(HELP_TITLE_MAX + 1), helpBody: "b".repeat(HELP_BODY_MAX + 1) })).errors).toEqual({
      helpTitle: [`The help card's title can be up to ${HELP_TITLE_MAX} characters.`],
      helpBody: [`The help card's text can be up to ${HELP_BODY_MAX} characters.`],
    });
    expect(helpCardOf({ helpTitle: "T", helpBody: "B" })).toEqual({ title: "T", body: "B" });
    for (const t of [null, undefined, {}, { helpTitle: "T", helpBody: null }, { helpTitle: null, helpBody: "B" }, { helpTitle: " ", helpBody: "B" }]) expect(helpCardOf(t)).toBeNull();
  });
});

describe("saving a template", () => {
  const name = `${P}Laptop problem`;

  it("stores the text blocks in the layouts and the help card in its own columns", async () => {
    signedInAs("admin");
    await saved(templateForm(name, { ...block("r", "t1", "Before you start", "Have the asset tag ready.\nIt is on the underside."), ...block("f", "t1", "For the desk", "Check the warranty.", { section: "4", order: "1" }), ...HELP }));
    const t = await template(name);
    const view = requesterLayoutOf(t.requesterLayout);
    expect(view.sections[0].left).toEqual(["requestFor", "editor", "subject", "text.t1", "description", "additional", "questions", "attachments"]);
    expect(view.texts).toEqual({ t1: { heading: "Before you start", body: "Have the asset tag ready.\nIt is on the underside." } });
    expect(formLayoutOf(t.formLayout).texts).toEqual({ t1: { heading: "For the desk", body: "Check the warranty." } });
    expect(helpCardOf(t)).toEqual({ title: HELP.helpTitle, body: HELP.helpBody });
    expect(t).toMatchObject({ helpTitle: "Before you ask", helpBody: "Check the cable first.\nThen tell us the asset tag." });
  });

  it("refuses text that is too long or half a card, and keeps what was stored", async () => {
    signedInAs("admin");
    const before = await template(name);
    const tooLong = await save(before.id, templateForm(name, { ...block("r", "t1", "Before you start", "b".repeat(TEXT_BODY_MAX + 1)), ...HELP }));
    expect(tooLong).toMatchObject({ error: "Check the text blocks.", fieldErrors: { "rbody_text.t1": [expect.stringContaining(String(TEXT_BODY_MAX))] } });
    const noSection = await save(before.id, templateForm(name, { ...block("r", "t2", "A new one", "", { section: "" }), ...HELP }));
    expect(noSection).toMatchObject({ error: "Check the text blocks.", fieldErrors: { "rsection_text.t2": ["Choose a section for this text block, or clear its text."] } });
    const halfCard = await save(before.id, templateForm(name, { helpTitle: "Only a title", helpBody: "" }));
    expect(halfCard).toMatchObject({ error: "Check the help card.", fieldErrors: { helpBody: [expect.any(String)] } });
    const both = await save(before.id, templateForm(name, { ...block("f", "t1", "h".repeat(TEXT_HEADING_MAX + 1), ""), helpTitle: "T", helpBody: "b".repeat(HELP_BODY_MAX + 1) }));
    expect(both).toMatchObject({ error: "Check the help card and the text blocks.", fieldErrors: { "fheading_text.t1": [expect.any(String)], helpBody: [expect.any(String)] } });
    const after = await template(name);
    expect(after).toMatchObject({ helpTitle: before.helpTitle, helpBody: before.helpBody, updatedAt: before.updatedAt });
    expect(after.requesterLayout).toEqual(before.requesterLayout);
    expect(after.formLayout).toEqual(before.formLayout);
  });

  it("refuses someone who may not manage request templates, and someone not signed in", async () => {
    const before = await template(name);
    const form = () => templateForm(name, { ...block("r", "t1", "Changed", "by someone else"), helpTitle: "Changed", helpBody: "by someone else" });
    signedInAs("tech");
    await expect(save(before.id, form())).rejects.toThrow("REDIRECT:/forbidden");
    await expect(save(null, templateForm(`${P}Not allowed`, HELP))).rejects.toThrow("REDIRECT:/forbidden");
    signedInAs("requester");
    await expect(save(before.id, form())).rejects.toThrow("REDIRECT:/forbidden");
    signedInAs("nobody");
    await expect(save(before.id, form())).rejects.toThrow("REDIRECT:/login");
    const after = await template(name);
    expect(after).toMatchObject({ helpTitle: before.helpTitle, helpBody: before.helpBody, updatedAt: before.updatedAt });
    expect(after.requesterLayout).toEqual(before.requesterLayout);
    expect(await db.requestTemplate.count({ where: { name: `${P}Not allowed` } })).toBe(0);
  });

  it("edits, moves and removes a block, and keeps the card when the page does not post it", async () => {
    signedInAs("admin");
    const { id } = await template(name);
    // Edited and moved to the right column of a second section; no help fields posted.
    await saved(templateForm(name, { ...block("r", "t1", "Now here", "Moved.", { section: "2", column: "right", order: "9" }), ...block("r", "t2", "", "A second note", { order: "1" }) }), id);
    let t = await template(name);
    let view = requesterLayoutOf(t.requesterLayout);
    expect(view.sections[0].left.slice(0, 2)).toEqual(["requestFor", "text.t2"]);
    expect(view.sections[1].right).toEqual(["firstRespondedAt", "completedAt", "text.t1"]);
    expect(view.texts).toEqual({ t1: { heading: "Now here", body: "Moved." }, t2: { heading: "", body: "A second note" } });
    expect(helpCardOf(t)).toEqual({ title: HELP.helpTitle, body: HELP.helpBody });
    // The technicians' designer posted no block this time: its block is gone, and the layout is the standard one again.
    expect(t.formLayout).toBeNull();
    // Removed by its tick box, and by clearing its words.
    await saved(templateForm(name, { ...block("r", "t1", "Now here", "Moved.", { section: "2", column: "right" }), "rremove_text.t1": "on", ...block("r", "t2", " ", " ") }), id);
    t = await template(name);
    expect(t.requesterLayout).toBeNull();
    // "Back to the usual portal form" takes the blocks with it, even ones too long to save; the card stays.
    await saved(templateForm(name, block("r", "t1", "Back", "again")), id);
    await saved(templateForm(name, { ...block("r", "t1", "Back", "b".repeat(TEXT_BODY_MAX + 1)), resetRequesterLayout: "on" }), id);
    t = await template(name);
    expect(t.requesterLayout).toBeNull();
    expect(helpCardOf(t)).toEqual({ title: HELP.helpTitle, body: HELP.helpBody });
    // Both fields posted empty: no card.
    await saved(templateForm(name, { ...block("r", "t1", "Before you start", "Have the asset tag ready."), helpTitle: "", helpBody: " " }), id);
    t = await template(name);
    expect(t).toMatchObject({ helpTitle: null, helpBody: null });
    view = requesterLayoutOf(t.requesterLayout);
    expect(view.texts).toEqual({ t1: { heading: "Before you start", body: "Have the asset tag ready." } });
  });
});

describe("a request from a template with text blocks", () => {
  const name = `${P}Laptop problem`;
  const portalForm = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it("is raised in the portal as before, and required fields are still checked", async () => {
    signedInAs("admin");
    const t = await template(name);
    // The description becomes mandatory; the view keeps its text block.
    await saved(templateForm(name, { ...block("r", "t1", "Before you start", "Have the asset tag ready."), req_description: "on", ...HELP }), t.id);
    const fresh = await template(name);
    expect(parseFieldConfig(fresh.fieldConfig).description).toMatchObject({ required: true });
    expect(requesterLayoutOf(fresh.requesterLayout).texts).toBeDefined();

    signedInAs("requester");
    const missing = await submitPortalRequest(fresh.id, undefined, portalForm({ subject: `${P}no description`, "text.t1": "posted under the block's name" }));
    expect(missing?.fieldErrors?.description).toBeDefined();
    expect(await db.request.count({ where: { subject: `${P}no description` } })).toBe(0);
    const noSubject = await submitPortalRequest(fresh.id, undefined, portalForm({ subject: " ", description: "Screen is black" }));
    expect(noSubject).toMatchObject({ error: "Check the highlighted fields.", fieldErrors: { subject: ["Enter a subject."] } });

    await expect(submitPortalRequest(fresh.id, undefined, portalForm({ subject: `${P}screen is black`, description: "Since this morning", "text.t1": "posted under the block's name", "rbody_text.t1": "x" }))).rejects.toThrow(
      /^REDIRECT:\/portal\/requests\/\d+\?created=1$/,
    );
    const request = await db.request.findFirstOrThrow({ where: { subject: `${P}screen is black` } });
    expect(request).toMatchObject({ templateId: fresh.id, requesterId: requester, description: "Since this morning", kind: "INCIDENT" });
    // A block stores nothing on the request.
    expect(request.customFields).toEqual({});
    expect(JSON.stringify(request)).not.toContain("posted under");
  });

  it("is raised by a technician as before, and the template's form rules still load", async () => {
    signedInAs("admin");
    const t = await template(name);
    await saved(templateForm(name, { ...block("f", "t1", "For the desk", "Check the warranty.", { section: "4", order: "1" }), ...block("r", "t1", "Before you start", "Have the asset tag ready."), req_description: "on" }), t.id);
    const fresh = await template(name);
    expect(formLayoutOf(fresh.formLayout).sections[3].left).toEqual(["subject", "text.t1", "description", "attachments"]);
    const by = { id: admin, name: "P361 Admin", type: "user" as const };
    await expect(createRequest({ kind: "INCIDENT", templateId: fresh.id, subject: `${P}from the desk`, requesterId: requester }, by)).rejects.toMatchObject({ fieldErrors: { description: expect.anything() } });
    const made = await createRequest({ kind: "INCIDENT", templateId: fresh.id, subject: `${P}from the desk`, description: "Called in", requesterId: requester }, by);
    expect(await db.request.findUniqueOrThrow({ where: { id: made.id } })).toMatchObject({ templateId: fresh.id, description: "Called in", customFields: {} });
    const rules = await formRulesForPage("INCIDENT", fresh.id, parseFieldConfig(fresh.fieldConfig), []);
    expect(Array.isArray(rules.rules)).toBe(true);
    expect(JSON.stringify(rules)).not.toContain("text.t1");
    expect(tech).not.toBe("");
  });
});
