import { describe, expect, it } from "vitest";
import { readReleaseTemplateTasks, releaseTasksAsText, releaseTemplateDefaults, releaseTemplateTasks } from "./templates";

describe("release templates", () => {
  it("reads stage prefixes by key or label and refuses unknown stages", () => {
    const r = readReleaseTemplateTasks("Testing: Run the regression suite\nuat: Sign-off from finance\nWrite release notes\n");
    expect(r).toEqual({
      tasks: [
        { stage: "testing", title: "Run the regression suite" },
        { stage: "uat", title: "Sign-off from finance" },
        { stage: null, title: "Write release notes" },
      ],
    });
    expect(releaseTasksAsText(r.tasks)).toBe("Testing: Run the regression suite\nUAT: Sign-off from finance\nWrite release notes");
    expect(readReleaseTemplateTasks("Tsting: typo").error).toMatch(/not a release stage/);
  });

  it("keeps only known defaults and drops bad stored stages", () => {
    expect(releaseTemplateDefaults({ title: "Q4 patch", bogus: "x", riskId: "" })).toEqual({ title: "Q4 patch" });
    expect(releaseTemplateTasks([{ stage: "nope", title: "Keep me" }, { title: "" }])).toEqual([{ stage: null, title: "Keep me" }]);
  });
});
