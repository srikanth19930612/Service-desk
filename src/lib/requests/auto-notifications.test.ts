// Phase 239: a request conversation's Auto notifications: which rules' mails they are, one entry per
// notification, and a survey's personal link never shown.
import { describe, expect, it } from "vitest";
import { autoNotificationLabel, groupAutoNotifications, isAutoNotification, withoutPersonalLinks, type AutoNotificationRow } from "./auto-notifications";

const at = (s: string) => new Date(`2026-11-18T10:00:${s}Z`);
const row = (id: string, event: string | null, when: Date, to: string[], extra: Partial<AutoNotificationRow> = {}): AutoNotificationRow => ({
  id,
  notificationEvent: event,
  subject: `Subject ${id}`,
  textBody: `Body ${id}`,
  toAddresses: to,
  ccAddresses: [],
  createdAt: when,
  ...extra,
});

describe("a request's Auto notifications", () => {
  it("are the mails a rule sent, except the technician's reply (shown as the reply)", () => {
    expect(isAutoNotification("request.created.requester")).toBe(true);
    expect(isAutoNotification("request.note.technician")).toBe(true);
    expect(isAutoNotification("sla.resolution.escalation")).toBe(true);
    expect(isAutoNotification("request.reply.requester")).toBe(false);
    // Mail sent by hand, or before the rule was recorded.
    expect(isAutoNotification(null)).toBe(false);
    expect(isAutoNotification("")).toBe(false);
  });

  it("are named as Setup names their rule", () => {
    expect(autoNotificationLabel("request.created.requester")).toBe("Request received");
    expect(autoNotificationLabel("request.assigned.technician")).toBe("Request assigned");
    expect(autoNotificationLabel("no.such.rule")).toBe("no.such.rule");
  });

  it("read one notification's mails (one per date format and zone) as one entry, oldest first", () => {
    const entries = groupAutoNotifications([
      row("late", "request.assigned.technician", at("30"), ["tech@x.test"]),
      row("first", "request.created.requester", at("05"), ["a@x.test"], { ccAddresses: ["c@x.test"] }),
      row("second", "request.created.requester", at("05"), ["b@x.test", "a@x.test"]),
      row("reply", "request.reply.requester", at("10"), ["a@x.test"]),
      row("byhand", null, at("12"), ["a@x.test"]),
    ]);
    expect(entries.map((e) => [e.id, e.label, e.to])).toEqual([
      ["first", "Request received", ["a@x.test", "c@x.test", "b@x.test"]],
      ["late", "Request assigned", ["tech@x.test"]],
    ]);
    expect(entries[0]).toMatchObject({ subject: "Subject first", body: "Body first", event: "request.created.requester" });
  });

  it("keep the same rule's notifications apart when sent at different times", () => {
    const entries = groupAutoNotifications([row("a", "request.updated.requester", at("01"), ["a@x.test"]), row("b", "request.updated.requester", at("09"), ["a@x.test"])]);
    expect(entries.map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("never show a survey's personal link", () => {
    expect(withoutPersonalLinks("Tell us how we did: https://desk.example.com/survey/Ab_c-12XyZ\n\nThanks")).toBe("Tell us how we did: (the requester's own survey link, not shown)\n\nThanks");
    expect(withoutPersonalLinks("Open it: https://desk.example.com/requests/41")).toBe("Open it: https://desk.example.com/requests/41");
    const [survey] = groupAutoNotifications([row("s", "survey.requester", at("01"), ["a@x.test"], { textBody: "Rate us at http://localhost:3000/survey/tok_EN-123" })]);
    expect(survey.body).toBe("Rate us at (the requester's own survey link, not shown)");
  });
});
