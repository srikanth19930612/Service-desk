// Phase 502: what a form refuses to send because the server could not take it in one go.
import { describe, expect, it } from "vitest";
import { tooMuchToSend } from "./upload-limits";

const MB = 1024 * 1024;
const form = (...sizes: number[]) => {
  const data = new FormData();
  data.set("subject", "Printer");
  sizes.forEach((s, i) => data.append("files", new File([new Uint8Array(s)], `photo-${i}.jpg`)));
  return data;
};

describe("what a form sends at once", () => {
  it("lets through no files, three phone photos and exactly 25 MB", () => {
    for (const d of [form(), form(4 * MB, 4 * MB, 4 * MB), form(10 * MB, 10 * MB, 5 * MB)]) expect(tooMuchToSend(d)).toBeNull();
  });

  it("names an empty file; a box with no file chosen is not one (Phase 507)", () => {
    expect(tooMuchToSend(form(4 * MB, 0))).toBe("photo-1.jpg is empty: there is nothing in it to send. Take it out, or choose the right file.");
    const none = form();
    none.append("files", new File([], ""));
    expect(tooMuchToSend(none)).toBeNull();
  });

  it("names the total beyond it, pasted pictures counted too", () => {
    expect(tooMuchToSend(form(10 * MB, 10 * MB, 6 * MB))).toMatch(/^Your files are 26\.0 MB together, and 25 MB is the most/);
    const both = form(10 * MB, 10 * MB);
    both.append("description-pictures", new File([new Uint8Array(6 * MB)], "pasted.png"));
    expect(tooMuchToSend(both)).toMatch(/26\.0 MB/);
  });
});
