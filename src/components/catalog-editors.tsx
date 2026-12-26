"use client";

import { useState } from "react";
import { ACCESS_QUESTIONS } from "@/lib/requests/access-form";
import { answersOf, QUESTION_TYPES, type ApprovalConfig, type Question, type QuestionType, type TaskTemplate } from "@/lib/requests/catalog";

type Option = { value: string; label: string };
const input = "rounded border border-slate-300 px-2 py-1 text-sm";
const addButton = "rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50";
const newId = () => Math.random().toString(36).slice(2, 10);

/** One choice per line, with what it means after a |. */
const choiceLines = (q: Question) => (q.options ?? []).map((o) => (q.optionHelp?.[o] ? `${o} | ${q.optionHelp[o]}` : o)).join("\n");
function readChoices(text: string): Pick<Question, "options" | "optionHelp"> {
  const options: string[] = [];
  const optionHelp: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const at = line.indexOf("|");
    const choice = (at < 0 ? line : line.slice(0, at)).trim();
    const help = at < 0 ? "" : line.slice(at + 1).trim();
    if (!choice || options.includes(choice)) continue;
    options.push(choice);
    if (help) optionHelp[choice] = help;
  }
  return { options, optionHelp };
}

/** The choices as typed: read on every change, but never rewritten under the person's hands. */
function ChoicesBox({ question, onChange }: { question: Question; onChange: (patch: Partial<Question>) => void }) {
  const [text, setText] = useState(() => choiceLines(question));
  return (
    <label className="block text-xs text-sd-muted sm:col-span-5">
      Choices, one per line. To explain one, add | and what it means.
      <textarea
        value={text}
        rows={Math.min(12, Math.max(3, text.split("\n").length + 1))}
        placeholder={"Read only | Open and read, no changes\nEdit | Add and change records"}
        aria-label="Choices"
        onChange={(e) => {
          setText(e.target.value);
          onChange(readChoices(e.target.value));
        }}
        className={`${input} mt-1 w-full text-sd-text`}
      />
    </label>
  );
}

/** Phase 452: asked always, or only when an earlier question was answered so. */
function AskWhen({ question, earlier, onChange }: { question: Question; earlier: Question[]; onChange: (patch: Partial<Question>) => void }) {
  const when = question.showWhen;
  if (!earlier.length && !when) return null;
  const on = earlier.find((q) => q.id === when?.id);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:col-span-5">
      <span className="text-xs text-sd-muted">Ask it</span>
      <select
        value={on ? on.id : ""}
        aria-label="Ask it"
        onChange={(e) => {
          const next = earlier.find((q) => q.id === e.target.value);
          onChange({ showWhen: next ? { id: next.id, values: answersOf(next).slice(0, 1) } : undefined });
        }}
        className={input}
      >
        <option value="">always</option>
        {earlier.map((q) => (
          <option key={q.id} value={q.id}>
            {`only when "${q.label || "the question above"}" is`}
          </option>
        ))}
      </select>
      {on
        ? answersOf(on).map((v) => (
            <label key={v} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={when!.values.includes(v)}
                onChange={(e) => {
                  const values = answersOf(on).filter((x) => (x === v ? e.target.checked : when!.values.includes(x)));
                  onChange({ showWhen: values.length ? { id: on.id, values } : undefined });
                }}
              />{" "}
              {v}
            </label>
          ))
        : null}
    </div>
  );
}

/** Questions shown to requesters; posted as JSON in the hidden input "questions". */
export function QuestionsEditor({ initial }: { initial: Question[] }) {
  const [items, setItems] = useState<Question[]>(initial);
  const set = (i: number, patch: Partial<Question>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  // A new round draws the boxes afresh when the whole form is replaced.
  const [round, setRound] = useState(0);
  const moveUp = (i: number) => setItems((xs) => xs.map((x, j) => (j === i - 1 ? xs[i] : j === i ? xs[i - 1] : x)));
  return (
    <div className="space-y-3">
      <input type="hidden" name="questions" value={JSON.stringify(items)} />
      {items.length === 0 ? <p className="text-sm text-slate-500">No questions.</p> : null}
      {items.map((q, i) => (
        <div key={`${round}-${q.id}`} className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_10rem_auto_auto_auto]" data-question>
          <input value={q.label} placeholder="Question" aria-label="Question" onChange={(e) => set(i, { label: e.target.value })} className={input} />
          <select value={q.type} aria-label="Answer type" onChange={(e) => set(i, { type: e.target.value as QuestionType })} className={input}>
            {Object.entries(QUESTION_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={q.required} onChange={(e) => set(i, { required: e.target.checked })} /> Required
          </label>
          {/* Phase 252: the reference's "Holds personally identifiable information (PII)". */}
          <label className="flex items-center gap-1 text-sm" title="Holds personally identifiable information (PII)">
            <input type="checkbox" checked={Boolean(q.pii)} onChange={(e) => set(i, { pii: e.target.checked, ...(e.target.checked ? {} : { erase: false }) })} /> Holds PII
          </label>
          <span className="flex">
            {i > 0 ? (
              <button type="button" onClick={() => moveUp(i)} className="rounded px-2 text-slate-500 hover:bg-slate-100" aria-label="Move question up" title="Move up">
                ↑
              </button>
            ) : null}
            <button type="button" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="rounded px-2 text-slate-500 hover:bg-slate-100" aria-label="Remove question">
              ✕
            </button>
          </span>
          <input value={q.help ?? ""} maxLength={500} placeholder="Description: what to write or pick here (optional)" aria-label="Description" onChange={(e) => set(i, { help: e.target.value })} className={`${input} sm:col-span-5`} />
          {q.type === "SELECT" || q.type === "MULTI" ? <ChoicesBox question={q} onChange={(patch) => set(i, patch)} /> : null}
          <AskWhen question={q} earlier={items.slice(0, i).filter((x) => answersOf(x).length)} onChange={(patch) => set(i, patch)} />
        </div>
      ))}
      <button type="button" className={addButton} onClick={() => setItems((xs) => [...xs, { id: newId(), label: "", type: "TEXT", required: false }])}>
        + Add question
      </button>{" "}
      <button
        type="button"
        className={addButton}
        onClick={() => {
          if (items.length && !window.confirm("Replace the questions above with the ready-made access form? Nothing is changed until you save.")) return;
          setItems(ACCESS_QUESTIONS);
          setRound((r) => r + 1);
        }}
      >
        Use the ready-made access form
      </button>
    </div>
  );
}

/** Approval stages; posted as JSON in the hidden input "approvalConfig". */
export function ApprovalsEditor({ initial, people, roles = [] }: { initial: ApprovalConfig; people: Option[]; roles?: Option[] }) {
  const [stages, setStages] = useState(initial);
  const encode = (a: ApprovalConfig[number]["approvers"][number]) => (a.type === "user" ? `user:${a.userId}` : a.type === "org_role" ? `role:${a.roleId}` : a.type);
  const decode = (v: string): ApprovalConfig[number]["approvers"][number] =>
    v.startsWith("user:") ? { type: "user", userId: v.slice(5) } : v.startsWith("role:") ? { type: "org_role", roleId: v.slice(5) } : { type: v as "manager" | "department_head" };
  return (
    <div className="space-y-3">
      <input type="hidden" name="approvalConfig" value={JSON.stringify(stages)} />
      {stages.length === 0 ? <p className="text-sm text-slate-500">No approval needed.</p> : null}
      {stages.map((s, i) => (
        <div key={i} className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 text-sm">
          <span className="py-1 font-medium">Stage {i + 1}</span>
          <select
            multiple
            aria-label={`Stage ${i + 1} approvers`}
            value={s.approvers.map(encode)}
            onChange={(e) =>
              setStages((xs) =>
                xs.map((x, j) =>
                  j === i
                    ? {
                        approvers: [...e.target.selectedOptions].map((o) => decode(o.value)),
                      }
                    : x,
                ),
              )
            }
            className={`${input} h-32 min-w-64`}
          >
            <option value="manager">Requester manager</option>
            <option value="department_head">Department head</option>
            {roles.map((r) => (
              <option key={r.value} value={`role:${r.value}`}>
                Role: {r.label}
              </option>
            ))}
            {people.map((p) => (
              <option key={p.value} value={`user:${p.value}`}>
                {p.label}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setStages((xs) => xs.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100" aria-label="Remove stage">
            ✕
          </button>
        </div>
      ))}
      {stages.length < 3 ? (
        <button type="button" className={addButton} onClick={() => setStages((xs) => [...xs, { approvers: [{ type: "manager" }] }])}>
          + Add approval stage
        </button>
      ) : null}
      <p className="text-xs text-slate-500">Click each approver you want. A stage with nobody to ask (for example, no manager on record) is skipped.</p>
    </div>
  );
}

/** Tasks created automatically; posted as JSON in the hidden input "taskTemplates". */
export function TaskTemplatesEditor({ initial, groups, technicians }: { initial: TaskTemplate[]; groups: Option[]; technicians: Option[] }) {
  const [items, setItems] = useState<TaskTemplate[]>(initial);
  const set = (i: number, patch: Partial<TaskTemplate>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-3">
      <input type="hidden" name="taskTemplates" value={JSON.stringify(items)} />
      {items.length === 0 ? <p className="text-sm text-slate-500">No automatic tasks.</p> : null}
      {items.map((t, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_10rem_10rem_10rem_auto]">
          <input value={t.title} placeholder="Task title" aria-label="Task title" onChange={(e) => set(i, { title: e.target.value })} className={input} />
          <select value={t.trigger} aria-label="When" onChange={(e) => set(i, { trigger: e.target.value as "create" | "approval" })} className={input}>
            <option value="create">When submitted</option>
            <option value="approval">When approved</option>
          </select>
          <select value={t.groupId ?? ""} aria-label="Group" onChange={(e) => set(i, { groupId: e.target.value || undefined })} className={input}>
            <option value="">No group</option>
            {groups.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
          <select value={t.ownerId ?? ""} aria-label="Owner" onChange={(e) => set(i, { ownerId: e.target.value || undefined })} className={input}>
            <option value="">No owner</option>
            {technicians.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="rounded px-2 text-slate-500 hover:bg-slate-100" aria-label="Remove task">
            ✕
          </button>
        </div>
      ))}
      <button type="button" className={addButton} onClick={() => setItems((xs) => [...xs, { title: "", trigger: "create" }])}>
        + Add task
      </button>
    </div>
  );
}
