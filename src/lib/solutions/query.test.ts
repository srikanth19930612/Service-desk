import { describe, expect, it } from "vitest";
import { anyWordQuery } from "./search-query";

describe("anyWordQuery", () => {
  it("joins words with OR and drops punctuation", () => {
    expect(anyWordQuery("My VPN won't connect!")).toBe("my | vpn | won | connect");
  });
  it("cannot be used to inject tsquery operators", () => {
    expect(anyWordQuery("a & !b | (c) <-> d:*")).toBeNull();
    expect(anyWordQuery("printer & (jam)")).toBe("printer | jam");
  });
  it("returns null for empty input", () => {
    expect(anyWordQuery("   ")).toBeNull();
  });
});
