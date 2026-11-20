import { describe, expect, it } from "vitest";
import { anonymizedEmail, ERASED, eraseAnswers, randomName, scrubFieldChanges, scrubUserChanges, withoutKeys } from "./anonymize";

// Phase 252: the reference's Privacy Settings, anonymizing a person.
describe("anonymizing a person", () => {
  it("gives a replacement name and an address no mail reaches", () => {
    expect(randomName(new Uint8Array([0, 1, 2, 3, 4, 31]))).toBe("Anonymized user ABCDE9");
    expect(randomName()).toMatch(/^Anonymized user [A-Z2-9]{6}$/);
    expect(anonymizedEmail("Ckabc123")).toBe("anonymized-ckabc123@anonymized.invalid");
  });

  it("drops the erased field values and says which held something", () => {
    expect(withoutKeys({ nok: "Mum, 0400 000", badge: "", floor: 3 }, ["nok", "badge", "gone"])).toEqual({ values: { floor: 3 }, erased: ["nok"] });
    expect(withoutKeys(null, ["nok"])).toEqual({ values: {}, erased: [] });
  });

  it("empties the erased answers and keeps the others", () => {
    const answers = [
      { id: "q1", label: "Home address", value: "1 Main St" },
      { id: "q2", label: "Laptop", value: "14 inch" },
      { id: "q3", label: "Next of kin", value: "" },
    ];
    expect(eraseAnswers(answers, new Set(["q1", "q3"]))).toEqual({
      answers: [
        { id: "q1", label: "Home address", value: "" },
        { id: "q2", label: "Laptop", value: "14 inch" },
        { id: "q3", label: "Next of kin", value: "" },
      ],
      erased: ["Home address"],
    });
    expect(eraseAnswers(null, new Set(["q1"]))).toEqual({ answers: null, erased: [] });
  });

  it("replaces erased values in request history, in both of its shapes", () => {
    const fields = new Set(["cf.nok", "answer.q1", "q1"]);
    const updated = { changes: [{ field: "cf.nok", label: "Next of kin", from: null, to: "Mum" }, { field: "statusId", label: "Status", from: "Open", to: "Closed" }] };
    expect(scrubFieldChanges(updated, fields)).toEqual({
      changes: { changes: [{ field: "cf.nok", label: "Next of kin", from: null, to: ERASED }, { field: "statusId", label: "Status", from: "Open", to: "Closed" }] },
      touched: true,
    });
    expect(scrubFieldChanges([{ field: "q1", label: "Home address", from: "1 Main St", to: "2 High St" }], fields)).toEqual({
      changes: [{ field: "q1", label: "Home address", from: ERASED, to: ERASED }],
      touched: true,
    });
    // Already erased, or nothing of it: untouched.
    expect(scrubFieldChanges({ changes: [{ field: "cf.nok", label: "Next of kin", from: ERASED, to: null }] }, fields).touched).toBe(false);
    expect(scrubFieldChanges({ source: "portal" }, fields)).toEqual({ changes: { source: "portal" }, touched: false });
  });

  it("replaces the person's details in their own audit entries", () => {
    const entry = { name: "Ann Lee", email: "ann@example.com", phone: null, userType: "REQUESTER", customFields: { ssn: "123", team: "Ops" } };
    expect(scrubUserChanges(entry, ["ssn"])).toEqual({
      changes: { name: ERASED, email: ERASED, phone: null, userType: "REQUESTER", customFields: { ssn: ERASED, team: "Ops" } },
      touched: true,
    });
    expect(scrubUserChanges({ roles: ["x"] }).touched).toBe(false);
    expect(scrubUserChanges(null).touched).toBe(false);
  });
});
