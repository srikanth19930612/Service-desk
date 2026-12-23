import { describe, expect, it } from "vitest";
import { fillPlaceholders, parseAction, timerMinutes, TimerConfig } from "./actions";
import { webhookUrlError } from "./webhook-url";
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

  it("keep webhooks off the internal network and its disguises (Phase 161, SEC-01)", () => {
    for (const url of ["http://[::ffff:127.0.0.1]/", "http://[::]/", "http://0x7f.1/", "http://2130706433/"]) expect(webhookUrlError(url), url).toMatch(/own address/);
    for (const url of ["http://10.0.0.5/", "http://192.168.1.1/", "http://172.17.0.1/", "http://[fd00::1]/", "http://169.254.169.254/latest/"]) expect(webhookUrlError(url, {}), url).toMatch(/internal network/);
    expect(webhookUrlError("http://10.0.0.5/", { WEBHOOK_ALLOWED_HOSTS: "10.0.0.0/8" })).toBeNull();
    expect(webhookUrlError("https://user:secret@hooks.example.com/x")).toMatch(/header/);
  });

  it("call over https only, but for a host the server allows (Phase 415)", () => {
    expect(webhookUrlError("http://hooks.example.com/x", {})).toMatch(/https:\/\/ address/);
    expect(webhookUrlError("https://hooks.example.com/x", {})).toBeNull();
    expect(webhookUrlError("http://intranet.example/x", { WEBHOOK_ALLOWED_HOSTS: "intranet.example" })).toBeNull();
    expect(webhookUrlError("http://10.0.0.5/", { WEBHOOK_ALLOWED_HOSTS: "10.0.0.0/8" })).toBeNull();
    // An allowed internal network does not open plain http to the rest of the world.
    expect(webhookUrlError("http://hooks.example.com/x", { WEBHOOK_ALLOWED_HOSTS: "10.0.0.0/8" })).toMatch(/https:\/\/ address/);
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
