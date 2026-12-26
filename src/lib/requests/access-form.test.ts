import { describe, expect, it } from "vitest";
import { ACCESS_QUESTIONS, NOT_LISTED } from "./access-form";
import { askedQuestions, pickedChoices, questionProblem, QuestionsSchema, readAnswers, tidyQuestions, type Question } from "./catalog";

const form = (values: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) for (const x of [v].flat()) f.append(`q_${k}`, x);
  return f;
};

describe("the ready-made access form", () => {
  it("is a form the template can keep, with every choice of its lists explained or plain", () => {
    expect(QuestionsSchema.safeParse(ACCESS_QUESTIONS).success).toBe(true);
    expect(questionProblem(ACCESS_QUESTIONS)).toBeNull();
    expect(tidyQuestions(ACCESS_QUESTIONS)).toEqual(ACCESS_QUESTIONS);
  });

  it("asks for a name only when the application is not listed, and for a date only when it ends", () => {
    const missing = readAnswers(ACCESS_QUESTIONS, form({ app: NOT_LISTED, need: "New access", level: "Edit", duration: "Until a date", why: "Month end." }));
    expect(Object.keys(missing.errors).sort()).toEqual(["q_appName", "q_until"]);
    const full = readAnswers(ACCESS_QUESTIONS, form({ app: "Email and Office apps", need: "New access", level: "Read only", duration: "As long as I do this job", why: "Month end." }));
    expect(full.errors).toEqual({});
    expect(full.answers.map((a) => a.id)).toEqual(["app", "need", "level", "duration", "why"]);
  });

  it("does not ask for a level when access is taken away, nor keep one posted anyway", () => {
    const r = readAnswers(ACCESS_QUESTIONS, form({ app: "Email and Office apps", need: "Remove access", level: "Administrator", duration: "Until a date", why: "I moved." }));
    expect(r.errors).toEqual({});
    expect(r.answers.map((a) => a.id)).toEqual(["app", "need", "why"]);
  });
});

describe("questions that wait on another answer", () => {
  const q = (over: Partial<Question> & { id: string }): Question => ({ label: over.id, type: "TEXT", required: false, ...over });
  const chain = [q({ id: "a", type: "YES_NO" }), q({ id: "b", type: "MULTI", options: ["x", "y"], showWhen: { id: "a", values: ["Yes"] } }), q({ id: "c", showWhen: { id: "b", values: ["y"] } })];

  it("asks down the chain, for yes and no and for several choices", () => {
    const asked = (given: Record<string, string[]>) => askedQuestions(chain, (x) => given[x.id] ?? []).map((x) => x.id);
    expect(asked({})).toEqual(["a"]);
    expect(asked({ a: ["No"], b: ["y"] })).toEqual(["a"]);
    expect(asked({ a: ["Yes"], b: ["x"] })).toEqual(["a", "b"]);
    expect(asked({ a: ["Yes"], b: ["x", "y"] })).toEqual(["a", "b", "c"]);
    expect(readAnswers(chain, form({ a: "yes", b: ["x", "y"], c: "ok" })).answers.map((a) => a.value)).toEqual(["Yes", "x, y", "ok"]);
  });

  it("reads several choices back from the text they are kept as, commas of their own included", () => {
    const apps = q({ id: "m", type: "MULTI", options: ["accounts", "Tally Prime, accounts", "Mail"] });
    const kept = (picked: string[]) => readAnswers([apps], form({ m: picked })).answers[0].value;
    for (const picked of [["Tally Prime, accounts"], ["accounts", "Tally Prime, accounts"], ["Tally Prime, accounts", "Mail"], ["accounts", "Mail"]]) expect(pickedChoices(apps, kept(picked))).toEqual(apps.options!.filter((o) => picked.includes(o)));
    expect(pickedChoices(apps, "Gone, Mail")).toEqual(["Mail"]);
    expect(pickedChoices(apps, "")).toEqual([]);
  });

  it("names a condition that can never be met", () => {
    expect(questionProblem(chain)).toBeNull();
    expect(questionProblem([chain[1], chain[0]])).toContain('"b"');
    expect(questionProblem([chain[0], { ...chain[1], options: ["x"] }, chain[2]])).toContain('"c"');
  });

  it("keeps descriptions only for the choices there are", () => {
    expect(tidyQuestions([q({ id: "s", type: "SELECT", options: ["A", "A", "B"], optionHelp: { A: "first", Gone: "old" }, help: "  " })])).toEqual([{ id: "s", label: "s", type: "SELECT", required: false, options: ["A", "B"], optionHelp: { A: "first" } }]);
    expect(tidyQuestions([q({ id: "t", options: ["left over"], optionHelp: { x: "y" } })])).toEqual([{ id: "t", label: "t", type: "TEXT", required: false }]);
  });
});
