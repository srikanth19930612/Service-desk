import { describe, expect, it } from "vitest";
import { renderCustomerMail } from "@/lib/mail/customer-layout";
import { contrast, MAIL_ACCENTS, mailColourErrors, mailColours, softOn } from "@/lib/mail/mail-colours";
import { withInstanceName } from "@/lib/instance-name";
import { noticeBody, noticeLink } from "@/lib/notification-text";
import { customerText, detailRows, heldAsOld, isCustomerMail, mailStage, replyNote } from "./customer-mail";
import { NOTIFICATION_EVENTS, PLACEHOLDERS, ruleText } from "./notification-events";
import { PREVIOUS_TEXTS } from "./notification-previous";
import { reopenWindowText, type ReplySettings } from "./reopen";

const now = new Date("2026-12-25T10:00:00Z");
const status = (systemKey: string | null, statusType = "COMPLETED", name = systemKey ?? "Custom", stopTimer = statusType === "COMPLETED") => ({ name, systemKey, statusType, stopTimer, color: "#2563eb" });
const request = (over: object = {}) => ({
  subject: "Printer <jams>",
  statusId: "s",
  status: status("in_progress", "IN_PROGRESS", "In Progress", false),
  priority: { name: "High" },
  technician: { name: "Ravi Kumar" },
  closedAt: null,
  resolvedAt: null,
  updatedAt: now,
  editorWaitingSince: null,
  mergedIntoId: null,
  ...over,
});
const settings: ReplySettings & { createFromEmail: boolean } = { reopenFromStatusIds: [], reopenMode: "WITHIN_DAYS", reopenWithinHours: 24, createFromEmail: true };
const closure = { autoCloseResolvedAfterDays: 3 };
const note = (over: object, s: Partial<typeof settings> = {}, c = closure, merged: string | null = null) => replyNote(request(over), { ...settings, ...s }, c, merged, now);
const closed = { status: status("closed"), closedAt: now, resolvedAt: now };

describe("what a mail says about replying", () => {
  it("names the window as it is set, and what happens after it", () => {
    expect(note(closed)).toBe("If you need more help with this, reply to this email within 24 hours of closing and we will reopen the request. A later reply starts a new request linked to this one.");
    expect(note(closed, { reopenWithinHours: 48 })).toContain("within 2 days of closing");
    expect(note(closed, { createFromEmail: false })).toContain("After that, please raise a new request.");
  });

  it("follows the other settings, and promises nothing the desk will not do", () => {
    expect(note(closed, { reopenMode: "ALWAYS" })).toBe("If you need more help with this, reply to this email and we will reopen the request.");
    expect(note(closed, { reopenMode: "NEW_REQUEST" })).toContain("Your reply will start a new request");
    expect(note(closed, { reopenMode: "NEW_REQUEST", createFromEmail: false })).toBe("If you need more help with this, please raise a new request.");
    expect(note(closed, { reopenMode: "CONVERSATION" })).toContain("our team will read it");
    // Nobody is told of a reply to a cancelled request.
    expect(note({ status: status("canceled"), closedAt: now })).toBe("If you still need help with this, please raise a new request.");
    expect(note({ status: status("resolved"), resolvedAt: now })).toBe("If the problem is not fixed, reply to this email and we will reopen the request. If we do not hear from you, the request closes after 3 days.");
    expect(note({ status: status("resolved"), resolvedAt: now }, {}, { autoCloseResolvedAfterDays: 0 })).not.toContain("closes");
    expect(note({})).toBe("If you want to add anything, reply to this email.");
  });

  it("names the request it was merged into only when told to", () => {
    expect(note({ ...closed, mergedIntoId: "x" }, {}, closure, "INC-7")).toContain("your request INC-7");
    expect(note({ ...closed, mergedIntoId: "x" })).toContain("another request about the same matter");
  });

  it("puts hours in words", () => {
    expect([1, 24, 36, 48, 72].map(reopenWindowText)).toEqual(["1 hour", "24 hours", "36 hours", "2 days", "3 days"]);
  });
});

describe("the details card", () => {
  it("shows the priority and the technician only where the portal does, and the status in the requester's words", () => {
    expect(detailRows("INC-42", request(), ["technician"]).map((r) => r.label)).toEqual(["Request", "Subject", "Status", "Handled by"]);
    expect(detailRows("INC-42", request(), ["priority"]).map((r) => r.value)).toEqual(["INC-42", "Printer <jams>", "In Progress", "High"]);
    expect(detailRows("INC-42", request({ technician: null, status: status(null, "IN_PROGRESS", "Waiting for vendor X", true) }), ["technician"]).at(-1)).toMatchObject({ label: "Status", value: "Waiting" });
  });

  it("leaves to the banner what the banner says, and ends with the day it was raised", () => {
    const rows = detailRows("INC-42", request(), [], "25 Dec 2026, 10:09 pm");
    expect(rows.filter((r) => r.inBanner).map((r) => r.label)).toEqual(["Request", "Subject"]);
    expect(rows.at(-1)).toEqual({ label: "Raised on", value: "25 Dec 2026, 10:09 pm" });
  });
});

describe("the stage a mail shows", () => {
  it("follows the status, and says nothing where it would mislead", () => {
    const at = (s: ReturnType<typeof status>, mergedIntoId: string | null = null) => mailStage({ status: s, mergedIntoId });
    expect(at(status("open", "OPEN"))).toBe(1);
    expect(at(status("in_progress", "IN_PROGRESS"))).toBe(2);
    expect(at(status("on_hold", "IN_PROGRESS", "On Hold", true))).toBe(2);
    expect(at(status(null, "IN_PROGRESS", "Waiting for vendor X", true))).toBe(2);
    expect(at(status("resolved"))).toBe(3);
    expect(at(status("closed"))).toBe(4);
    expect(at(status("canceled"))).toBeNull();
    expect(at(status(null, "COMPLETED", "Rejected"))).toBeNull();
    expect(at(status("closed"), "other")).toBeNull();
  });
});

describe("the colours", () => {
  it("are the organisation's unless picked, and the mark follows the banner", () => {
    expect(mailColours({ main: null, mark: null }, "teal")).toEqual({ main: MAIL_ACCENTS.teal, mark: MAIL_ACCENTS.teal });
    expect(mailColours({ main: "#1f0a4d", mark: "#e1061a" }, "teal")).toEqual({ main: "#1f0a4d", mark: "#e1061a" });
  });

  it("always read well", () => {
    for (const main of [...Object.values(MAIL_ACCENTS), "#1f0a4d"]) {
      expect(contrast(main, "#ffffff"), main).toBeGreaterThanOrEqual(4.5);
      expect(contrast(softOn(main), main), main).toBeGreaterThanOrEqual(4.5);
    }
    expect(mailColourErrors({ main: "#1f0a4d", mark: "#e1061a" })).toEqual({});
    expect(mailColourErrors({ main: "#ffe000", mark: "#ffff00" })).toMatchObject({ mailMain: [expect.stringContaining("Too light")], mailMark: [expect.stringContaining("Too light")] });
    expect(mailColourErrors({ main: "red", mark: "" })).toEqual({ mailMain: ["Pick a colour."], mailMark: ["Pick a colour."] });
  });
});

describe("a rule's text", () => {
  const rows = detailRows("INC-42", request(), []);
  const values = { "requester.name": "Asha", "request.ref": "INC-42", "request.subject": "# Not a heading", "request.resolution": "Changed the <roller>." };

  it("becomes a heading, blocks and plain text that starts with the news", () => {
    const m = customerText("# We have it\r\n\r\nHello {{requester.name}},\r\n\r\nLogged as {{request.ref}}.\r\n\r\n{{request.details}}\r\n\r\n{{request.button}}", values, { rows, portalUrl: "https://desk.example/portal/requests/42" });
    expect(m.heading).toBe("We have it");
    expect(m.blocks.map((b) => b.kind)).toEqual(["text", "text", "details", "button"]);
    expect(m.preview).toBe("Logged as INC-42.");
    expect(m.text).toBe("We have it\n\nHello Asha,\n\nLogged as INC-42.\n\nRequest: INC-42\nSubject: Printer <jams>\nStatus: In Progress\n\nView your request: https://desk.example/portal/requests/42");
    // The bell notice made from the mail says the news and opens the request.
    expect(noticeBody(m.text)).toBe("We have it");
    expect(noticeLink(m.text, "https://desk.example")).toBe("/portal/requests/42");
  });

  it("leaves the button out for someone who cannot sign in, and empty lines with it", () => {
    const m = customerText("Hello.\n\n{{request.button}}\n\n{{request.portalLink}}\n\n{{request.nothing}}", values, { rows, portalUrl: null });
    expect(m.blocks).toHaveLength(1);
    expect(m.text).toBe("Hello.");
  });

  it("sets the resolution apart, and only a first line of the rule's own is a heading", () => {
    const m = customerText("{{request.subject}}\n\n{{request.resolution}}", values, { rows, portalUrl: null });
    expect(m.heading).toBeNull();
    expect(m.blocks[1]).toMatchObject({ kind: "quote", html: "Changed the &lt;roller&gt;." });
    expect(customerText("{{request.resolution}}", values, { rows, portalUrl: null, hideResolution: true }).blocks).toHaveLength(0);
  });
});

describe("the layout", () => {
  const mail = (over: object = {}) =>
    renderCustomerMail({
      subject: "[INC-42] <b>",
      reference: "INC-42",
      heading: "Hello <script>",
      about: "About <u>",
      stage: 2,
      blocks: [{ kind: "text", text: "One\nTwo <i>" }, { kind: "details", rows: [{ label: "Subject", value: "<img src=x>", dot: "red;background:url(x)" }] }, { kind: "button", label: "View", url: 'https://x.example/?a="b' }],
      preview: "Peek",
      instanceName: "Acme & Co",
      logo: null,
      colours: mailColours({ main: null, mark: null }, "teal"),
      footnote: "Foot",
      ...over,
    });

  it("escapes everything people typed, and takes no colour that is not one", () => {
    const html = mail();
    expect(html).not.toMatch(/<script|<img src=x|<i>|<u>|url\(x\)|a="b/);
    expect(html).toContain("One<br>Two");
  });

  it("carries the organisation's colour, its name as words, and the logo only when there is one", () => {
    const html = mail({ logo: "https://desk.example/instance-logo?v=1" });
    expect(html).toContain(`bgcolor="${MAIL_ACCENTS.teal}"`);
    expect(html).toContain('src="https://desk.example/instance-logo?v=1"');
    expect(mail()).not.toContain("<img");
    expect(withInstanceName(html, "New name")).toContain("New name</span>");
  });

  it("says what the request is about under the heading, or as the heading of a mail without one", () => {
    expect(mail()).toContain("About &lt;u&gt;</p>");
    expect(mail({ heading: null })).toContain("About &lt;u&gt;</h1>");
    expect(mail({ heading: null })).not.toContain("About &lt;u&gt;</p>");
  });

  it("draws the stages only with the details, and in words for those who cannot see them", () => {
    expect(mail()).toContain("Stage 2 of 4: In progress");
    expect(mail({ stage: null })).not.toContain("Stage ");
    expect(mail({ blocks: [{ kind: "text", text: "A reply" }] })).not.toContain("Stage ");
  });

  it("is ready for phones and dark pages, and stays small enough for Gmail to show whole", () => {
    const html = mail();
    expect(html).toContain("prefers-color-scheme:dark");
    expect(html).toContain("max-width:480px");
    expect(html.length).toBeLessThan(20_000);
  });
});

describe("the standard texts", () => {
  const customer = NOTIFICATION_EVENTS.filter((e) => isCustomerMail(e.event));

  it("use only placeholders that exist, and keep the number in the subject", () => {
    for (const e of customer) {
      expect(e.subject, e.event).toContain("[{{request.ref}}]");
      for (const [, key] of `${e.subject} ${e.body}`.matchAll(/\{\{([\w.]+)\}\}/g)) expect(Object.keys(PLACEHOLDERS), `${e.event}: ${key}`).toContain(key);
    }
  });

  it("start switched off for the mails that are new", () => {
    for (const event of ["request.in_progress.requester", "request.on_hold.requester", "request.reopened.requester", "request.followup.requester"]) {
      expect(NOTIFICATION_EVENTS.find((e) => e.event === event)).toMatchObject({ defaultEnabled: false });
    }
  });

  it("reach a desk whose saved text was never edited, and leave an edited one alone", () => {
    const def = NOTIFICATION_EVENTS.find((e) => e.event === "request.closed.requester")!;
    const [old] = PREVIOUS_TEXTS[def.event];
    expect(ruleText(def, null).body).toBe(def.body);
    expect(ruleText(def, { ...old, body: old.body.replace(/\n/g, "\r\n") }).body).toBe(def.body);
    expect(ruleText(def, { ...old, body: `${old.body} Bye.` }).body).toBe(`${old.body} Bye.`);
    expect(ruleText(def, { ...old, subject: "Mine" })).toEqual({ ...old, subject: "Mine" });
    for (const event of Object.keys(PREVIOUS_TEXTS)) expect(NOTIFICATION_EVENTS.some((e) => e.event === event)).toBe(true);
  });
});

describe("requests raised before the mails to customers start (Phase 442)", () => {
  const zone = "Asia/Kolkata";
  const held = (event: string, at: string, from: string | null = "2026-12-26") => heldAsOld(event, new Date(at), from, zone);

  it("counts the day in the organisation's zone, and the day itself is not old", () => {
    expect(held("request.closed.requester", "2026-12-25T18:29:59.999Z")).toBe(true);
    expect(held("request.closed.requester", "2026-12-25T18:30:00Z")).toBe(false);
    expect(held("request.closed.requester", "2026-12-04T10:00:00Z", null)).toBe(false);
  });

  it("holds back the automatic mails to customers only", () => {
    const old = "2026-12-04T10:00:00Z";
    const customer = NOTIFICATION_EVENTS.map((e) => e.event).filter(isCustomerMail);
    expect(customer.filter((e) => !held(e, old)).sort()).toEqual(["request.approval.need_info.requester", "request.note.requester", "request.reply.requester"]);
    const team = NOTIFICATION_EVENTS.map((e) => e.event).filter((e) => !isCustomerMail(e));
    expect(team.filter((e) => held(e, old))).toEqual([]);
    for (const e of ["business_rule", "custom_action"]) expect(held(e, old)).toBe(false);
  });
});
