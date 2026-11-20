// Phase 246: the reference's Global variables: names, the form's rows, and the values webhooks are filled with.
import { describe, expect, it } from "vitest";
import { globalKeysIn, globalPlaceholder, globalValues, readGlobalGroup, storedVariables } from "./global-variables";

const form = (over: Partial<{ name: string; description: string; names: string[]; values: string[] }> = {}) => ({ name: "Vendor", description: "", names: ["api_key"], values: ["s3cret"], ...over });
const errors = (r: ReturnType<typeof readGlobalGroup>) => ("fieldErrors" in r ? r.fieldErrors : null);

describe("a group of global variables", () => {
  it("reads the form's rows, dropping blank ones", () => {
    expect(readGlobalGroup(form({ description: "  Vendor desk  ", names: ["api_key", "", "region"], values: ["s3cret", "", "eu"] }))).toEqual({
      group: { name: "Vendor", description: "Vendor desk", variables: [{ name: "api_key", value: "s3cret" }, { name: "region", value: "eu" }] },
    });
  });

  it("takes names that read as placeholders", () => {
    expect(errors(readGlobalGroup(form({ name: "" })))?.name).toEqual(["Enter a name."]);
    expect(errors(readGlobalGroup(form({ name: "2fast" })))?.name?.[0]).toMatch(/^Start with a letter/);
    expect(errors(readGlobalGroup(form({ name: "has space" })))?.name?.[0]).toMatch(/^Start with a letter/);
    expect(errors(readGlobalGroup(form({ names: ["api-key"] })))?.variables?.[0]).toMatch(/^"api-key": Start with a letter/);
  });

  it("keeps names unique: groups across the desk, variables in a group, whatever their case", () => {
    expect(errors(readGlobalGroup(form(), ["vendor"]))?.name).toEqual(["Another group has this name."]);
    expect(errors(readGlobalGroup(form({ names: ["key", "KEY"], values: ["a", "b"] })))?.variables).toEqual(['"KEY" is in the group twice.']);
  });

  it("needs a value for each name, a name for each value, one variable at least and ten at most", () => {
    expect(errors(readGlobalGroup(form({ names: ["key"], values: [" "] })))?.variables).toEqual(['"key" needs a value.']);
    expect(errors(readGlobalGroup(form({ names: [""], values: ["orphan"] })))?.variables).toEqual(["Every value needs a name."]);
    expect(errors(readGlobalGroup(form({ names: [], values: [] })))?.variables).toEqual(["Add at least one variable."]);
    const eleven = Array.from({ length: 11 }, (_, i) => `v${i}`);
    expect(errors(readGlobalGroup(form({ names: eleven, values: eleven })))?.variables).toEqual(["A group holds at most 10 variables."]);
  });

  it("writes and finds its placeholders", () => {
    expect(globalPlaceholder("Vendor", "api_key")).toBe("{{global.Vendor.api_key}}");
    expect(globalKeysIn("Bearer {{global.Vendor.api_key}} and {{ global.Vendor.region }} but not {{request.ref}}")).toEqual(["global.Vendor.api_key", "global.Vendor.region"]);
  });

  it("opens every stored value for a webhook, naming the ones that cannot be opened", () => {
    const open = (stored: string) => {
      if (stored === "broken") throw new Error("cannot open");
      return stored.toUpperCase();
    };
    const groups = [
      { name: "Vendor", variables: [{ name: "api_key", value: "abc" }, { name: "old", value: "broken" }] },
      { name: "Chat", variables: [{ name: "token", value: "xyz" }, { bad: true }] },
    ];
    expect(globalValues(groups, open)).toEqual({ values: { "global.Vendor.api_key": "ABC", "global.Chat.token": "XYZ" }, unreadable: ["global.Vendor.old"] });
    expect(storedVariables(null)).toEqual([]);
  });
});
