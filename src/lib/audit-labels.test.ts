import { describe, expect, it } from "vitest";
import { codesFor, operationLabel, passwordEntry, recordTypeLabel } from "./audit-labels";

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

  it("says of a password what was done, to which one and where (Phase 512)", () => {
    expect([operationLabel("credential.shown"), operationLabel("credential.copied"), operationLabel("credential.changed")]).toEqual(["Password shown", "Password copied", "Password changed"]);
    expect(recordTypeLabel("Credential")).toBe("Password");
    expect(codesFor("password shown").operations.concat(codesFor("password shown").parts)).toContain("credential.shown");
    expect(passwordEntry("credential.shown", "Credential", { name: "File server", site: "Mumbai Plant", customer: "Sunrise Textiles", detail: "Current password" })).toEqual({ name: "File server", place: "Mumbai Plant, Sunrise Textiles", detail: "Current password" });
    expect(passwordEntry("vault.access_given", "User", { person: "Arjun Rao", access: "See and copy. All sites" })).toEqual({ name: "Arjun Rao", place: "Access to Passwords", detail: "See and copy. All sites" });
    expect(passwordEntry("vault.imported", "Credential", { added: 3, changed: 1 })?.detail).toBe("3 added, 1 changed");
    // One code a working day; an entry from before says its minutes.
    expect(passwordEntry("vault.unlocked", "User", { hours: 12 })?.detail).toBe("For 12 hours");
    expect(passwordEntry("vault.unlocked", "User", { minutes: 10 })?.detail).toBe("For 10 minutes");
    expect(passwordEntry("update", "Site", { name: "Mumbai Plant" })).toBeNull();
    expect(passwordEntry("credential.shown", "Credential", null)).toBeNull();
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
