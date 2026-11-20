"use client";

import { useState } from "react";
import { QUESTION_TYPES, type ApprovalConfig, type Question, type QuestionType, type TaskTemplate } from "@/lib/requests/catalog";

type Option = { value: string; label: string };
const input = "rounded border border-slate-300 px-2 py-1 text-sm";
const addButton = "rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50";
const newId = () => Math.random().toString(36).slice(2, 10);

/** Questions shown to requesters; posted as JSON in the hidden input "questions". */
export function QuestionsEditor({ initial }: { initial: Question[] }) {
  const [items, setItems] = useState<Question[]>(initial);
  const set = (i: number, patch: Partial<Question>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-3">
      <input type="hidden" name="questions" value={JSON.stringify(items)} />
      {items.length === 0 ? <p className="text-sm text-slate-500">No questions.</p> : null}
      {items.map((q, i) => (
        <div key={q.id} className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_10rem_auto_auto_auto]">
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
          <button type="button" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))} className="rounded px-2 text-slate-500 hover:bg-slate-100" aria-label="Remove question">
            ✕
          </button>
          {q.type === "SELECT" || q.type === "MULTI" ? (
            <input
              value={(q.options ?? []).join(", ")}
              placeholder="Choices, separated by commas"
              aria-label="Choices"
              onChange={(e) => set(i, { options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
              className={`${input} sm:col-span-5`}
            />
          ) : null}
        </div>
      ))}
      <button type="button" className={addButton} onClick={() => setItems((xs) => [...xs, { id: newId(), label: "", type: "TEXT", required: false }])}>
        + Add question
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
      <p className="text-xs text-slate-500">Hold Ctrl (or Cmd) to pick several approvers. A stage with nobody to ask (for example, no manager on record) is skipped.</p>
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
