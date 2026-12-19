import { createElement as h, type FC } from "react";
import { describe, expect, it } from "vitest";
import { blankCell, cardTable, headText, titleColumn } from "./card-table";

const SelectAll: FC<{ label: string }> = () => null;
const SortHead: FC<{ label?: string; href?: string }> = () => null;

describe("rows as cards on a phone (Phase 393)", () => {
  it("reads a head's words, whatever it is made of", () => {
    expect(headText("Due by")).toBe("Due by");
    expect(headText(h(SortHead, { label: "Subject", href: "?sort=subject" }))).toBe("Subject");
    expect(headText(h("span", { className: "pl-1.5" }, h(SortHead, { label: "ID", href: "?sort=id" })))).toBe("ID");
    // A tick box's label and words for screen readers are not a column's name.
    expect(headText(h(SelectAll, { label: "Select all problems" }))).toBe("");
    expect(headText(h("span", { className: "sr-only" }, "Actions"))).toBe("");
    expect(headText("")).toBe("");
    expect(headText(null)).toBe("");
  });

  it("finds the column that names the row", () => {
    expect(titleColumn(["", "Problem ID", "Title", "Status"])).toBe(2);
    expect(titleColumn(["", "Problems", "Status", "Tasks"])).toBe(1);
    expect(titleColumn(["ID", "Subject", "Status"])).toBe(1);
    expect(titleColumn(["", "Tag", "Name", "Product"])).toBe(2);
    expect(titleColumn(["PO #", "Name"])).toBe(1);
    expect(titleColumn(["Project", "Code", "Title", "Status"])).toBe(2);
    expect(titleColumn(["", "ID", "Contracts", "Owner"])).toBe(2);
    expect(titleColumn(["Asset", "Product", "Receipt"])).toBe(0);
    // Nothing but numbers: the first head there is.
    expect(titleColumn(["", "ID", "Code"])).toBe(1);
  });

  it("names only the columns after the title, safely quoted", () => {
    const t = cardTable([h(SelectAll, { label: "Select all" }), "Problem ID", "Title", "Status", 'The "odd" \\ one']);
    expect(t["data-title"]).toBe(3);
    expect(t.style).toEqual({ "--c4": '"Status"', "--c5": '"The \\"odd\\" \\\\ one"' });
  });

  it("leaves out empty cells, not zeros or real text", () => {
    for (const empty of [null, undefined, false, "", "—", "-", h("span", { className: "text-slate-400" }, "—")]) expect(blankCell(empty)).toBe(true);
    for (const full of [0, "0", "Open", h("span", null, "Unassigned"), h(SortHead), h("input", { type: "checkbox" })]) expect(blankCell(full)).toBe(false);
  });
});
