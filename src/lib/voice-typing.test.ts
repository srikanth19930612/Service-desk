import { describe, expect, it } from "vitest";
import { greetingFor, heardText, tidySpoken } from "./voice-typing";

describe("the words heard (Phase 445)", () => {
  it("joins the sentences", () => {
    expect(heardText(["the engineer comes tomorrow", " please keep the laptop on "])).toBe("the engineer comes tomorrow please keep the laptop on");
  });
  it("does not repeat a sentence a phone sends again, longer each time", () => {
    expect(heardText(["the", "the engineer", "The engineer comes", "The engineer comes"])).toBe("The engineer comes");
  });
  it("keeps a word that only looks like the start of the next", () => {
    expect(heardText(["the", "then we call"])).toBe("the then we call");
  });
  it("is empty for silence", () => expect(heardText(["", "  "])).toBe(""));
});

describe("the words typed", () => {
  it.each([
    ["the engineer comes tomorrow", "The engineer comes tomorrow."],
    ["we fixed it full stop please restart", "We fixed it. Please restart."],
    ["is it working question mark", "Is it working?"],
    ["bring the laptop comma the charger and the bag", "Bring the laptop, the charger and the bag."],
    ["we are done new paragraph call us if it happens again next line thank you", "We are done.\n\nCall us if it happens again.\nThank you."],
    ["ticket number 4.5 is closed", "Ticket number 4.5 is closed."],
    ["full stop", "."],
    ["   ", ""],
  ])("%s", (said, typed) => expect(tidySpoken(said, "en-IN")).toBe(typed));
  it("leaves another language as it was heard", () => {
    expect(tidySpoken(" रेपु  comma ", "hi-IN")).toBe("रेपु comma");
  });
});

it("greets by name, never by a mail address", () => {
  expect(greetingFor("Asha Rao")).toBe("Hello Asha Rao,");
  expect(greetingFor("asha@example.com")).toBeNull();
  expect(greetingFor(" ")).toBeNull();
});
