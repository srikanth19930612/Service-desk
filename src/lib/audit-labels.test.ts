import { describe, expect, it } from "vitest";
import { codesFor, operationLabel, recordTypeLabel } from "./audit-labels";

describe("the audit log in plain words (Phase 394)", () => {
  it("writes an operation out", () => {
    expect(operationLabel("contract.created")).toBe("Contract created");
    expect(operationLabel("change.stage_approved")).toBe("Change stage approved");
    expect(operationLabel("businessView.deleted")).toBe("Business view deleted");
    expect(operationLabel("ci.downtime_added")).toBe("CI downtime added");
    expect(operationLabel("sla.escalated")).toBe("SLA escalated");
    expect(operationLabel("update")).toBe("Changed");
    expect(operationLabel("login")).toBe("Signed in");
    // A code no one wrote words for still reads as words, never as nothing.
    expect(operationLabel("something.quite_new")).toBe("Something quite new");
  });

  it("writes a record type out", () => {
    expect(recordTypeLabel("SoftwareLicense")).toBe("Software licence");
    expect(recordTypeLabel("BusinessRule")).toBe("Business rule");
    expect(recordTypeLabel("Setting.mailServers")).toBe("Settings: mail servers");
    expect(recordTypeLabel("lookup.regions")).toBe("List: regions");
    expect(recordTypeLabel("Ci")).toBe("CI");
    expect(recordTypeLabel("requests")).toBe("Requests");
  });

  it("finds the codes behind the words the page shows", () => {
    expect(codesFor("Contract created").parts).toContain("contract.created");
    expect(codesFor("change stage approved").parts).toContain("change.stage_approved");
    expect(codesFor("business rule").parts).toContain("businessrule");
    expect(codesFor("signed in").operations).toEqual(expect.arrayContaining(["login", "login.entra"]));
    expect(codesFor("person").records).toContain("User");
    expect(codesFor(" ")).toEqual({ operations: [], records: [], parts: [] });
  });
});
