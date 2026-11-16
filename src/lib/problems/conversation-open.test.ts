// Phase 197: the problem's Actions open a form of its Conversations tab from the address.
import { describe, expect, it } from "vitest";
import { readConversationOpen } from "@/lib/problems/conversation-open";

describe("the form a problem's Actions opened", () => {
  it("is Send notification with the reference's audience for each notify item", () => {
    expect(readConversationOpen({ notify: "addresses" })).toEqual({ form: "notify", audience: "addresses" });
    expect(readConversationOpen({ notify: "technicians" })).toEqual({ form: "notify", audience: "technicians" });
    expect(readConversationOpen({ notify: "requesters" })).toEqual({ form: "notify", audience: "requesters" });
  });

  it("is Add note for Add note", () => {
    expect(readConversationOpen({ open: "note" })).toEqual({ form: "note", audience: "technicians" });
  });

  it("is none for anything else, with the form's own first audience", () => {
    expect(readConversationOpen({})).toEqual({ form: null, audience: "technicians" });
    expect(readConversationOpen({ notify: "everyone", open: "mail" })).toEqual({ form: null, audience: "technicians" });
    expect(readConversationOpen({ notify: ["requesters"] })).toEqual({ form: null, audience: "technicians" });
    // A notify item wins over a note.
    expect(readConversationOpen({ notify: "requesters", open: "note" })).toEqual({ form: "notify", audience: "requesters" });
  });
});
