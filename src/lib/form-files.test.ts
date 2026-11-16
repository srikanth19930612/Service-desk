// Phase 194: reading a record form's Attachments box and the per-record cap.
import { describe, expect, it } from "vitest";
import { fileCapProblem, formFiles, formRemovals, MAX_RECORD_FILES } from "@/lib/form-files";

const form = (entries: [string, string | File][]) => {
  const fd = new FormData();
  for (const [k, v] of entries) fd.append(k, v);
  return fd;
};

describe("the files picked on a form", () => {
  it("are the drop box's files, leaving out an empty pick and anything that is not a file", () => {
    const a = new File(["plan"], "plan.txt", { type: "text/plain" });
    const b = new File(["photo"], "photo.png", { type: "image/png" });
    const fd = form([
      ["files", a],
      ["files", new File([], "", { type: "application/octet-stream" })],
      ["files", "not-a-file"],
      ["files", b],
      ["other", new File(["x"], "elsewhere.txt")],
    ]);
    expect(formFiles(fd).map((f) => f.name)).toEqual(["plan.txt", "photo.png"]);
  });

  it("are none on a form without the box", () => {
    expect(formFiles(form([["title", "Printers"]]))).toEqual([]);
  });
});

describe("the files ticked to remove", () => {
  it("are their ids, once each, without blanks", () => {
    expect(formRemovals(form([["removeFiles", "a1"], ["removeFiles", ""], ["removeFiles", "b2"], ["removeFiles", "a1"]]))).toEqual(["a1", "b2"]);
  });

  it("are at most as many as a record keeps", () => {
    const many = Array.from({ length: MAX_RECORD_FILES + 5 }, (_, i) => ["removeFiles", `f${i}`] as [string, string]);
    expect(formRemovals(form(many))).toHaveLength(MAX_RECORD_FILES);
  });
});

describe("the cap on a record's files", () => {
  it("counts what the record keeps once the ticked files go, plus the new ones", () => {
    expect(MAX_RECORD_FILES).toBe(50);
    expect(fileCapProblem(48, 2)).toBeNull();
    expect(fileCapProblem(49, 2)).toBe("A record keeps at most 50 files; this one would have 51.");
    // A full record with two ticked to remove takes two new ones, not three.
    expect(fileCapProblem(50 - 2, 2)).toBeNull();
    expect(fileCapProblem(50 - 2, 3)).toBe("A record keeps at most 50 files; this one would have 51.");
    // A new record starts from none.
    expect(fileCapProblem(0, 10)).toBeNull();
    expect(fileCapProblem(-1, 50)).toBeNull();
  });
});
