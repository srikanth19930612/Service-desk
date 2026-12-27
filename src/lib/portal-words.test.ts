import { describe, expect, it } from "vitest";
import { PORTAL_WORDS, portalWords, thanksFor } from "@/lib/portal-words";

describe("the portal's words", () => {
  it("are the standard ones where the box is blank, and the administrator's elsewhere", () => {
    expect(portalWords({})).toEqual(PORTAL_WORDS);
    expect(portalWords({ issueLabel: "  ", serviceLabel: " Ask for something " })).toEqual({ ...PORTAL_WORDS, serviceLabel: "Ask for something" });
  });
  it("put the request's number in the note after sending", () => {
    expect(thanksFor({}, "INC-7")).toBe("Thanks, your request INC-7 has been received. We have emailed you a confirmation.");
    expect(thanksFor({ thanksText: "{number} is with us. Quote {number} on the phone." }, "INC-$&")).toBe("INC-$& is with us. Quote INC-$& on the phone.");
    expect(thanksFor({ thanksText: "We will call you." }, "INC-7")).toBe("We will call you.");
  });
});