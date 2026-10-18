import { describe, expect, it } from "vitest";
import { fillPlaceholders, parseAction, timerMinutes, TimerConfig, webhookUrlError } from "./actions";
import { renderWebhook } from "./webhooks";

describe("custom action definitions", () => {
  it("parse a stored action and reject a broken one", () => {
    expect(parseAction({ kind: "CHECKLIST", config: { templateId: "c1" } })).toEqual({ kind: "CHECKLIST", config: { templateId: "c1" } });
    expect(parseAction({ kind: "CHECKLIST", config: {} })).toBeNull();
    expect(parseAction({ kind: "SOMETHING", config: {} })).toBeNull();
    const timer = parseAction({ kind: "TIMER", config: { hours: 2 } });
    expect(timer?.kind).toBe("TIMER");
    if (timer?.kind === "TIMER") expect(timerMinutes(timer.config)).toBe(120);
    expect(timerMinutes(TimerConfig.parse({ days: 1, hours: 1, minutes: 1 }))).toBe(1501);
  });

  it("keep webhooks off this server's own addresses", () => {
    expect(webhookUrlError("https://hooks.example.com/x")).toBeNull();
    expect(webhookUrlError("http://localhost:3000/x")).toMatch(/own address/);
    expect(webhookUrlError("http://127.0.0.1/x")).toMatch(/own address/);
    expect(webhookUrlError("ftp://example.com/x")).toMatch(/http/);
    expect(webhookUrlError("not a url")).toMatch(/full http/);
  });

  it("render a call with placeholders in the URL, headers and parameters", () => {
    const values = { "request.ref": "INC-7", "request.subject": "Printer & scanner" };
    expect(fillPlaceholders("Ticket {{request.ref}}: {{ request.subject }} {{nope}}", values)).toBe("Ticket INC-7: Printer & scanner ");
    const get = renderWebhook({ url: "https://h.example.com/{{request.ref}}", method: "GET", headers: [{ name: "X-Key", value: "k-{{request.ref}}" }], params: [{ name: "subject", value: "{{request.subject}}" }] }, values);
    expect(get.url).toBe("https://h.example.com/INC-7?subject=Printer+%26+scanner");
    expect(get.headers).toEqual({ "X-Key": "k-INC-7" });
    expect(get.body).toBeNull();
    const post = renderWebhook({ url: "https://h.example.com/hook", method: "POST", headers: [], params: [{ name: "ref", value: "{{request.ref}}" }] }, values);
    expect(JSON.parse(post.body!)).toEqual({ ref: "INC-7" });
    expect(post.headers["Content-Type"]).toBe("application/json");
  });
});
