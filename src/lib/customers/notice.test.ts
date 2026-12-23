import { describe, expect, it } from "vitest";
import { linkedNotice, linkedParam, madeNotice, madeParam } from "./notice";

describe("the notice a customers action leaves in the address", () => {
  it("says what was linked", () => {
    expect(linkedNotice(linkedParam({ people: 2, requests: 1 }))).toBe("Linked 2 people and marked 1 request.");
    expect(linkedNotice("1-0")).toBe("Linked 1 person and marked 0 requests.");
  });
  it("says what was made", () => {
    expect(madeNotice(madeParam({ customers: 1, sites: 1, people: 1, requests: 0 }))).toBe("Made 1 customer from 1 site; 1 person and 0 requests now belong to them.");
    expect(madeNotice("31-31-0-18")).toBe("Made 31 customers from 31 sites; 0 people and 18 requests now belong to them.");
  });
  it("reads nothing else", () => {
    for (const bad of [undefined, "", "2", "2-1-3", "a-b", "2-1<script>", ["2-1"], "-1-2", "12345678-1"]) expect(linkedNotice(bad as never)).toBeNull();
    for (const bad of [undefined, "1-2-3", "1-2-3-4-5", "x"]) expect(madeNotice(bad as never)).toBeNull();
  });
});