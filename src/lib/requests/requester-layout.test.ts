import { describe, expect, it } from "vitest";
import {
  DEFAULT_REQUESTER_LAYOUT,
  parseRequesterLayout,
  readRequesterFields,
  requesterEditable,
  requesterLayoutFromForm,
  requesterLayoutOf,
  requesterLayoutToSave,
  requesterShown,
} from "./form-layout";

const get = (f: Record<string, string>) => (n: string) => f[n] ?? null;

/** The template page as it opens for a requester view: every shown field where it is. */
function pageFor(layout = DEFAULT_REQUESTER_LAYOUT) {
  const form: Record<string, string> = {};
  layout.sections.forEach((s, si) => {
    form[`rtitle_${si + 1}`] = s.title;
    for (const [col, keys] of [["left", s.left], ["right", s.right]] as const)
      keys.forEach((k, i) => Object.assign(form, { [`rsection_${k}`]: String(si + 1), [`rcolumn_${k}`]: col, [`rorder_${k}`]: String(i + 1) }));
  });
  for (const k of layout.readOnly) form[`rreadonly_${k}`] = "on";
  return form;
}

describe("requester views", () => {
  it("are the usual portal form by default", () => {
    expect(requesterLayoutOf(null)).toBe(DEFAULT_REQUESTER_LAYOUT);
    expect(requesterShown(DEFAULT_REQUESTER_LAYOUT)).toEqual(["requestFor", "editor", "subject", "description", "additional", "questions", "attachments", "createdAt", "resolutionDueAt", "responseDueAt", "firstRespondedAt", "completedAt"]);
    // The request's dates only show on the requester's edit form: never theirs to fill in.
    expect(requesterEditable(DEFAULT_REQUESTER_LAYOUT)).toEqual(["requestFor", "editor", "subject", "description", "additional", "questions", "attachments"]);
    expect(parseRequesterLayout("junk")).toBeNull();
  });

  it("show only the fields placed, but always the subject, additional fields and questions", () => {
    const l = parseRequesterLayout({ sections: [{ title: " Triage ", left: ["categoryId", "slaId", "categoryId"], right: ["priorityId"] }], readOnly: ["priorityId", "subject", "siteId"] })!;
    // Request for and the Editor field, left out by a view saved before they could be placed, keep their place at the top.
    expect(l.sections[0]).toEqual({ title: "Triage", left: ["requestFor", "editor", "categoryId", "subject", "additional", "questions"], right: ["priorityId"] });
    // Technician-only fields (the SLA, the requester) never reach the portal; read-only needs a shown field that can be.
    expect(requesterShown(l)).not.toContain("slaId");
    expect(l.readOnly).toEqual(["priorityId"]);
    expect(requesterEditable(l)).toEqual(["requestFor", "editor", "categoryId", "subject", "additional", "questions"]);
  });

  it("read the template page, and are stored only when they differ from the usual form", () => {
    expect(requesterLayoutFromForm(get(pageFor()))).toEqual(DEFAULT_REQUESTER_LAYOUT);
    expect(requesterLayoutToSave(get(pageFor()))).toBeNull();
    expect(requesterLayoutToSave(get({}))).toBeUndefined();
    const form = { ...pageFor(), rsection_description: "", rsection_categoryId: "1", rorder_categoryId: "0", rsection_priorityId: "3", rreadonly_priorityId: "on", rtitle_3: "Urgency" };
    const l = requesterLayoutToSave(get(form))!;
    expect(l.sections[0].left).toEqual(["categoryId", "requestFor", "editor", "subject", "additional", "questions", "attachments"]);
    expect(l.sections[2]).toEqual({ title: "Urgency", left: ["priorityId"], right: [] });
    expect(l.readOnly).toEqual(["priorityId"]);
    // A pinned field with no section still shows, in the last section used.
    const unpinned = requesterLayoutFromForm(get({ ...form, rsection_questions: "" }));
    expect(unpinned.sections[2].left).toContain("questions");
    expect(requesterLayoutToSave(get({ ...form, resetRequesterLayout: "on" }))).toBeNull();
  });

  it("let the portal read only the fields the requester may fill in", () => {
    const l = parseRequesterLayout({ sections: [{ title: "", left: ["categoryId", "priorityId", "emailsToNotify"], right: [] }], readOnly: ["priorityId"] })!;
    const posted = { categoryId: "cat1", priorityId: "high", statusId: "closed", technicianId: "t1", description: "sneaked in", emailsToNotify: "a@x.test, bad, b@x.test" };
    const { fields, badEmails } = readRequesterFields(l, get(posted));
    expect(fields).toEqual({ categoryId: "cat1", emailsToNotify: ["a@x.test", "b@x.test"] });
    expect(badEmails).toEqual(["bad"]);
    // The usual form: the description only, as before.
    expect(readRequesterFields(DEFAULT_REQUESTER_LAYOUT, get(posted)).fields).toEqual({ description: "sneaked in" });
  });

  it("place an additional field on its own, shown but never read-only", () => {
    const l = parseRequesterLayout({ sections: [{ title: "", left: ["cf.floor", "categoryId"], right: [] }], readOnly: ["cf.floor", "categoryId"] })!;
    expect(requesterShown(l)).toEqual(["requestFor", "editor", "cf.floor", "categoryId", "subject", "additional", "questions"]);
    expect(l.readOnly).toEqual(["categoryId"]);
    const form = { "rsection_cf.floor": "1", "rorder_cf.floor": "1", "rsection_cf.room": "", rsection_subject: "1" };
    const read = requesterLayoutFromForm(get(form), ["floor", "room"]);
    expect(read.sections[0].left).toEqual(["cf.floor", "requestFor", "editor", "subject", "additional", "questions"]);
  });

  it("offer status, mode, level, group, technician and assets, each but assets read-only if wanted", () => {
    const l = parseRequesterLayout({
      sections: [{ title: "", left: ["statusId", "modeId", "levelId", "groupId", "technicianId", "assets"], right: [] }],
      readOnly: ["statusId", "technicianId", "assets"],
    })!;
    expect(requesterShown(l)).toEqual(["requestFor", "editor", "statusId", "modeId", "levelId", "groupId", "technicianId", "assets", "subject", "additional", "questions"]);
    expect(l.readOnly).toEqual(["statusId", "technicianId"]);
    const posted = { statusId: "open", modeId: "web", levelId: "l1", groupId: "g1", technicianId: "t1" };
    expect(readRequesterFields(l, get(posted)).fields).toEqual({ modeId: "web", levelId: "l1", groupId: "g1" });
  });
});
