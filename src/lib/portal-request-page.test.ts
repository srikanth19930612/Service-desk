import { describe, expect, it } from "vitest";
import {
  DEFAULT_PORTAL_REQUEST_PAGE,
  MAX_PORTAL_PROPERTIES,
  parsePortalRequestPage,
  PORTAL_PROPERTIES,
  portalRequestPageFromForm,
  portalRequestPageOf,
  portalRequestPageToSave,
  portalTabsInView,
} from "./portal-request-page";

const get = (f: Record<string, string>) => (n: string) => f[n] ?? null;

describe("the portal's request page layout", () => {
  it("is today's panel by default: its nine rows in order, no requester card", () => {
    expect(portalRequestPageOf(null)).toBe(DEFAULT_PORTAL_REQUEST_PAGE);
    expect(DEFAULT_PORTAL_REQUEST_PAGE.properties).toEqual(["requestId", "status", "kind", "technician", "requester", "createdAt", "lastActivityAt", "approvalStatus", "attachments"]);
    expect(DEFAULT_PORTAL_REQUEST_PAGE.requesterCard).toBe(false);
  });

  it("keeps known properties once, at most twenty, and both cards", () => {
    const l = parsePortalRequestPage({ properties: ["priority", "nope", "priority", "status"], cards: ["requester", "requester"], requesterCard: true })!;
    expect(l).toMatchObject({ properties: ["priority", "status"], cards: ["requester", "properties"], requesterCard: true });
    const many = parsePortalRequestPage({ properties: PORTAL_PROPERTIES.map(([k]) => k) })!;
    expect(many.properties).toHaveLength(MAX_PORTAL_PROPERTIES);
    expect(many.properties[0]).toBe("requestId");
    expect(parsePortalRequestPage("junk")).toBeNull();
  });

  it("reads the Setup form, and is stored only when it differs from today's page", () => {
    // The form as it opens: today's properties ticked, numbered in order.
    const form: Record<string, string> = {};
    PORTAL_PROPERTIES.forEach(([k], i) => (form[`pplace_${k}`] = String(i + 1)));
    for (const k of DEFAULT_PORTAL_REQUEST_PAGE.properties) form[`pshow_${k}`] = "on";
    Object.assign(form, { pcard_properties: "1", pcard_requester: "2" });
    expect(portalRequestPageToSave(portalRequestPageFromForm(get(form)))).toBeNull();

    const changed = portalRequestPageFromForm(get({ ...form, pshow_priority: "on", pplace_priority: "1", pshow_kind: "", pcard_requester: "0", requesterCard: "on" }));
    expect(changed.properties.slice(0, 2)).toEqual(["requestId", "priority"]);
    expect(changed.properties).not.toContain("kind");
    expect(changed.cards).toEqual(["requester", "properties"]);
    expect(portalRequestPageToSave(changed)).toEqual(changed);
  });

  it("keeps additional fields as properties, within the twenty", () => {
    expect(parsePortalRequestPage({ properties: ["cf.floor", "status", "cf.Floor!", "cf.floor"] })!.properties).toEqual(["cf.floor", "status"]);
    const many = parsePortalRequestPage({ properties: [...PORTAL_PROPERTIES.map(([k]) => k).slice(0, 19), "cf.a", "cf.b"] })!;
    expect(many.properties).toHaveLength(MAX_PORTAL_PROPERTIES);
    expect(many.properties.at(-1)).toBe("cf.a");
    const form = { "pshow_cf.floor": "on", "pplace_cf.floor": "1", pshow_status: "on", pplace_status: "2" };
    expect(portalRequestPageFromForm((n) => (form as Record<string, string>)[n] ?? null, ["floor"]).properties).toEqual(["cf.floor", "status"]);
  });

  it("keeps today's tabs, Conversations first and Approvals and Escalation always among them", () => {
    expect(DEFAULT_PORTAL_REQUEST_PAGE.tabs).toEqual(["conversations", "approvals", "escalation"]);
    // A layout saved before tabs could be chosen has today's.
    expect(parsePortalRequestPage({ properties: [] })!.tabs).toEqual(["conversations", "approvals", "escalation"]);
    expect(parsePortalRequestPage({ tabs: ["resolution", "details", "conversations", "nope"] })!.tabs).toEqual(["conversations", "resolution", "details", "approvals", "escalation"]);
    // Phase 399: a layout saved before the Escalation tab gets it, after the tabs it lists.
    expect(parsePortalRequestPage({ tabs: ["approvals", "history"] })!.tabs).toEqual(["conversations", "approvals", "history", "escalation"]);
    expect(parsePortalRequestPage({ details: ["additional", "description"] })!.details).toEqual(["additional", "description", "properties", "resources"]);
  });

  it("reads the tabs and Details blocks from the Setup form", () => {
    const form: Record<string, string> = { ptab_resolution: "2", ptabshow_resolution: "on", ptab_approvals: "3", ptab_details: "4", pdetail_description: "0" };
    const l = portalRequestPageFromForm((n) => form[n] ?? null);
    // Details is not ticked, so it stays out.
    expect(l.tabs).toEqual(["conversations", "resolution", "approvals", "escalation"]);
    expect(l.details[0]).toBe("description");
  });

  it("folds tabs under More, never Conversations, and keeps old layouts without it", () => {
    expect(parsePortalRequestPage({ tabs: ["history"] })!.more).toEqual([]);
    const l = parsePortalRequestPage({ tabs: ["tasks", "history", "approvals"], more: ["conversations", "history", "checklists", "nope"] })!;
    // Only tabs that are shown can be under More.
    expect(l.more).toEqual(["history"]);
    expect(portalTabsInView(l, () => true)).toEqual({ shown: ["conversations", "tasks", "approvals", "escalation"], more: ["history"] });
    // A tab that does not apply (here Approvals) is left out of both.
    expect(portalTabsInView(l, (k) => k !== "approvals").shown).toEqual(["conversations", "tasks", "escalation"]);

    const form: Record<string, string> = { ptabshow_tasks: "on", ptab_tasks: "2", ptabshow_history: "on", ptab_history: "3", ptabmore_history: "on", ptabmore_conversations: "on" };
    const read = portalRequestPageFromForm(get(form));
    expect(read.tabs).toEqual(["conversations", "tasks", "history", "approvals", "escalation"]);
    expect(read.more).toEqual(["history"]);
  });
});
