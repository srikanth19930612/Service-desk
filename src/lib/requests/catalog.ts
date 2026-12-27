// Service catalog: template questions, approval rules, automatic tasks and visibility.
import * as z from "zod";

export const QUESTION_TYPES = {
  TEXT: "Short text",
  PARAGRAPH: "Paragraph",
  NUMBER: "Number",
  DATE: "Date",
  YES_NO: "Yes / No",
  SELECT: "Single choice",
  MULTI: "Multiple choice",
} as const;
export type QuestionType = keyof typeof QUESTION_TYPES;

export const QuestionSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1).max(300),
  type: z.enum(Object.keys(QUESTION_TYPES) as [QuestionType, ...QuestionType[]]),
  required: z.boolean().default(false),
  help: z.string().max(500).optional(),
  options: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  /** Phase 452: what a choice means, by choice; shown with the drop-down. */
  optionHelp: z.record(z.string().max(200), z.string().trim().max(300)).optional(),
  /** Phase 452: asked only when an earlier question was answered with one of these. */
  showWhen: z.object({ id: z.string().min(1).max(40), values: z.array(z.string().min(1).max(200)).min(1).max(50) }).optional(),
  /** Phase 252: the answer holds personally identifiable information (PII)... */
  pii: z.boolean().optional(),
  /** ...and is erased when the requester is anonymized (set in Privacy settings). */
  erase: z.boolean().optional(),
});
export const QuestionsSchema = z.array(QuestionSchema).max(50);
export type Question = z.infer<typeof QuestionSchema>;

export const ApproverRuleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("manager") }),
  z.object({ type: z.literal("department_head") }),
  z.object({ type: z.literal("user"), userId: z.string().min(1) }),
  /** Whoever holds this organisation role for the request (its site, department, group). */
  z.object({ type: z.literal("org_role"), roleId: z.string().min(1) }),
]);
export const ApprovalConfigSchema = z.array(z.object({ approvers: z.array(ApproverRuleSchema).min(1).max(10) })).max(3);
export type ApprovalConfig = z.infer<typeof ApprovalConfigSchema>;

export const TaskTemplateSchema = z.object({
  title: z.string().trim().min(1).max(250),
  description: z.string().max(5000).optional(),
  groupId: z.string().optional(),
  ownerId: z.string().optional(),
  trigger: z.enum(["create", "approval"]).default("create"),
});
export const TaskTemplatesSchema = z.array(TaskTemplateSchema).max(30);
export type TaskTemplate = z.infer<typeof TaskTemplateSchema>;

export const VisibilitySchema = z.object({
  userGroupIds: z.array(z.string()).default([]),
  siteIds: z.array(z.string()).default([]),
  departmentIds: z.array(z.string()).default([]),
  /** Phase 500: the people of these customers. */
  customerIds: z.array(z.string()).default([]),
});
export type Visibility = z.infer<typeof VisibilitySchema>;

const safe = <T>(schema: z.ZodType<T>, json: unknown, fallback: T): T => {
  const r = schema.safeParse(json);
  return r.success ? r.data : fallback;
};
export const parseQuestions = (json: unknown) => safe(QuestionsSchema, json, []);
export const parseApprovalConfig = (json: unknown) => safe(ApprovalConfigSchema, json, []);
export const parseTaskTemplates = (json: unknown) => safe(TaskTemplatesSchema, json, []);
export const parseVisibility = (json: unknown) => safe(VisibilitySchema, json, { userGroupIds: [], siteIds: [], departmentIds: [], customerIds: [] });

/**
 * True when a requester may use the template. An empty visibility means everyone;
 * otherwise matching any listed group, site, department or customer is enough.
 */
export function isVisibleTo(v: Visibility, user: { siteId: string | null; departmentId: string | null; customerId: string | null; userGroupIds: string[] }) {
  if (!v.userGroupIds.length && !v.siteIds.length && !v.departmentIds.length && !v.customerIds.length) return true;
  return (
    v.userGroupIds.some((g) => user.userGroupIds.includes(g)) ||
    Boolean(user.siteId && v.siteIds.includes(user.siteId)) ||
    Boolean(user.departmentId && v.departmentIds.includes(user.departmentId)) ||
    Boolean(user.customerId && v.customerIds.includes(user.customerId))
  );
}

export type Answer = { id: string; label: string; value: string };

/**
 * The history field of a question's answer. Phase 328: the portal's edit and the console's
 * resources both write it so (the resources wrote the bare question id before), so each can tell
 * the other changed an answer since its page was opened, and a question named like a request field
 * ("subject") is never taken for that field.
 */
export const answerField = (questionId: string) => `answer.${questionId}`;
export const isAnswerField = (field: string) => field.startsWith("answer.");

/** The answers a question can be waited on for: its choices, or yes and no. */
export const answersOf = (q: Question): string[] => (q.type === "YES_NO" ? ["Yes", "No"] : q.type === "SELECT" || q.type === "MULTI" ? (q.options ?? []) : []);

/**
 * Phase 452: the questions to ask, given the answers so far (each question's answers as a list). One
 * waiting on a question that is itself not asked is not asked either. Shared by the form and its check.
 */
export function askedQuestions(questions: Question[], answers: (q: Question) => string[]): Question[] {
  const given = new Map<string, string[]>();
  const asked: Question[] = [];
  for (const q of questions) {
    if (q.showWhen && !q.showWhen.values.some((v) => given.get(q.showWhen!.id)?.includes(v))) continue;
    asked.push(q);
    given.set(q.id, answers(q));
  }
  return asked;
}

/** What stops a condition from ever working: it waits on a later question, or an answer that is gone. */
export function questionProblem(questions: Question[]): string | null {
  for (const [i, q] of questions.entries()) {
    if (!q.showWhen) continue;
    const on = questions.slice(0, i).find((x) => x.id === q.showWhen!.id);
    if (!on || q.showWhen.values.some((v) => !answersOf(on).includes(v))) return `"${q.label}" is asked only for an answer that is no longer on the form above it. Set "Ask it" again.`;
  }
  return null;
}

/** The questions as they are kept: a description only for the choices there are. */
export function tidyQuestions(questions: Question[]): Question[] {
  return questions.map(({ optionHelp, options, help, ...q }) => {
    const choice = q.type === "SELECT" || q.type === "MULTI";
    const kept = choice ? Object.fromEntries((options ?? []).flatMap((o) => (optionHelp?.[o] ? [[o, optionHelp[o]]] : []))) : {};
    return { ...q, ...(help?.trim() ? { help: help.trim() } : {}), ...(choice ? { options: [...new Set(options ?? [])] } : {}), ...(Object.keys(kept).length ? { optionHelp: kept } : {}) };
  });
}

/**
 * Phase 452: the choices a stored answer names. Several are kept as one text with commas between them,
 * and a choice may have a comma of its own, so the text is read by the choices, longest first.
 */
export function pickedChoices(q: Question, value: string): string[] {
  let rest = `, ${value}, `;
  const found = new Set<string>();
  for (const o of [...(q.options ?? [])].sort((a, b) => b.length - a.length)) {
    if (!rest.includes(`, ${o}, `)) continue;
    found.add(o);
    rest = rest.replace(`, ${o}, `, ", ");
  }
  return (q.options ?? []).filter((o) => found.has(o));
}

/** Validates form input for the template questions (fields named q_<id>). */
export function readAnswers(questions: Question[], form: FormData): { answers: Answer[]; errors: Record<string, string[]> } {
  const answers: Answer[] = [];
  const errors: Record<string, string[]> = {};
  const posted = (q: Question) => form.getAll(`q_${q.id}`).map((v) => String(v).trim()).filter(Boolean);
  // Phase 452: a question that waits on another answer is only asked, and only kept, when it was given.
  for (const q of askedQuestions(questions, (x) => (x.type === "YES_NO" ? posted(x).map((v) => (v === "yes" ? "Yes" : "No")) : posted(x)))) {
    const key = `q_${q.id}`;
    const raw = posted(q);
    let value = q.type === "MULTI" ? raw.join(", ") : (raw[0] ?? "");
    if (q.type === "YES_NO" && value) value = value === "yes" ? "Yes" : "No";
    if (!value) {
      if (q.required) errors[key] = ["Required."];
      continue;
    }
    if (q.type === "NUMBER" && Number.isNaN(Number(value))) errors[key] = ["Enter a number."];
    if (q.type === "DATE" && Number.isNaN(Date.parse(value))) errors[key] = ["Enter a date."];
    if ((q.type === "SELECT" || q.type === "MULTI") && q.options?.length) {
      const picked = q.type === "MULTI" ? raw : [raw[0]];
      if (picked.some((p) => !q.options!.includes(p))) errors[key] = ["Pick from the list."];
    }
    if (value.length > 5000) errors[key] = ["Too long."];
    answers.push({ id: q.id, label: q.label, value });
  }
  return { answers, errors };
}

/**
 * Phase 281: the answers to save when a request's answers are edited. The form asks only the
 * template's current questions, so the stored answers to questions taken off the template since
 * (or re-added under a new id) were never on it; they stay, after the answers given. Pure.
 */
export function withUnaskedAnswers(stored: unknown, given: Answer[], questions: Question[]): Answer[] {
  const asked = new Set(questions.map((q) => q.id));
  const kept = (Array.isArray(stored) ? stored : []).filter(
    (a): a is Answer => Boolean(a) && typeof a === "object" && typeof a.id === "string" && typeof a.label === "string" && typeof a.value === "string" && !asked.has(a.id),
  );
  return [...given, ...kept.filter((a, i) => kept.findIndex((b) => b.id === a.id) === i)];
}

/** Turns approval rules into approver ids per stage. Stages with nobody resolvable are dropped. */
export function resolveApprovers(
  config: ApprovalConfig,
  requester: { id: string; reportingToId: string | null; departmentHeadId: string | null; orgRoleHolders?: Record<string, string> },
  activeUserIds: Set<string>,
): string[][] {
  return config
    .map((stage) =>
      [
        ...new Set(
          stage.approvers
            .map((a) =>
              a.type === "manager"
                ? requester.reportingToId
                : a.type === "department_head"
                  ? requester.departmentHeadId
                  : a.type === "org_role"
                    ? (requester.orgRoleHolders?.[a.roleId] ?? null)
                    : a.userId,
            )
            .filter((id): id is string => Boolean(id) && activeUserIds.has(id!)),
        ),
      ],
    )
    .filter((ids) => ids.length > 0);
}
