import { describe, expect, it } from "vitest";
import { offersPickUp, pickedUpMessage } from "./pick-up";

describe("Pick up (Phase 305)", () => {
  it("is offered only while nobody holds the record", () => {
    expect(offersPickUp(null)).toBe(true);
    expect(offersPickUp("someone")).toBe(false);
  });

  it("names who holds the request and points to Assign", () => {
    expect(pickedUpMessage("Meera")).toBe("Already assigned to Meera. Use Assign to give it to someone else.");
  });
});
