// Phase 200: Send notification on changes and releases: the reference's defaults, typed
// addresses, the ticked choices, and To / Cc / Bcc each address once.
import { describe, expect, it } from "vitest";
import { readConversationOpen } from "@/lib/problems/conversation-open";
import { MAX_NOTIFY_RECIPIENTS, NOTIFY_GROUPS, notifyDefaults, parseAddresses, readNotifyPicks, splitRecipients } from "@/lib/record-notify";

describe("the form's subject and message", () => {
  it("start in the reference's words, without its thread markers", () => {
    expect(notifyDefaults("release", "RL-4", "Directory upgrade", "https://desk.example/releases/4")).toEqual({
      subject: "Notification for Release with ID: RL-4.",
      message: "Release title: Directory upgrade\nRelease link: https://desk.example/releases/4",
    });
    expect(notifyDefaults("change", "CH-6", "Rotate keys", "https://desk.example/changes/6")).toEqual({
      subject: "Notification for Change ID: CH-6",
      message: "Change title: Rotate keys\nChange link: https://desk.example/changes/6",
    });
  });
});

describe("typed addresses", () => {
  it("are split on commas, semicolons and spaces, each once and in lower case", () => {
    expect(parseAddresses(" Ann@Example.com, bob@example.com;ann@example.com\ncarl@example.org ")).toEqual({ ok: ["ann@example.com", "bob@example.com", "carl@example.org"], bad: [] });
  });

  it("name what is not an address", () => {
    expect(parseAddresses("ann@example.com, not-an-address, bob@, @example.com")).toEqual({ ok: ["ann@example.com"], bad: ["not-an-address", "bob@", "@example.com"] });
    expect(parseAddresses(null)).toEqual({ ok: [], bad: [] });
    expect(parseAddresses("   ")).toEqual({ ok: [], bad: [] });
  });
});

describe("the ticked roles and groups", () => {
  it("are read once each, unknown groups dropped", () => {
    expect(readNotifyPicks("release", ["manager", "manager", "all"], ["groupMembers", "milestoneOwners", "junk", "groupMembers"])).toEqual({
      roles: ["manager", "all"],
      groups: ["groupMembers", "milestoneOwners"],
    });
    expect(readNotifyPicks("change", "owner", "milestoneOwners")).toEqual({ roles: ["owner"], groups: [] });
    expect(readNotifyPicks("change", undefined, null)).toEqual({ roles: [], groups: [] });
  });

  it("offer the groups whose links exist for each kind", () => {
    expect(NOTIFY_GROUPS.release.map((g) => g.key)).toEqual(["groupMembers", "requestRequesters", "requestTechnicians", "changeOwners", "problemTechnicians", "projectOwners", "milestoneOwners"]);
    expect(NOTIFY_GROUPS.change.map((g) => g.key)).toEqual(["groupMembers", "requestRequesters", "requestTechnicians", "problemTechnicians", "releaseManagers", "projectOwners"]);
    expect(NOTIFY_GROUPS.release[1].label).toBe("Requesters of requests that initiated the release");
  });
});

describe("To, Cc and Bcc", () => {
  it("keep each address once, in the first field it appears in", () => {
    expect(splitRecipients(["a@x.io", "B@x.io"], ["b@x.io", "c@x.io", "c@x.io"], ["a@x.io", "d@x.io"])).toEqual({ to: ["a@x.io", "b@x.io"], cc: ["c@x.io"], bcc: ["d@x.io"], total: 4 });
    expect(splitRecipients([], ["c@x.io"], [])).toEqual({ to: [], cc: ["c@x.io"], bcc: [], total: 1 });
    expect(MAX_NOTIFY_RECIPIENTS).toBe(100);
  });
});

describe("the form the Actions open", () => {
  it("is Send notification for a change's or release's open=notify", () => {
    expect(readConversationOpen({ open: "notify" })).toEqual({ form: "notify", audience: "technicians" });
    expect(readConversationOpen({ open: "note" }).form).toBe("note");
  });
});
