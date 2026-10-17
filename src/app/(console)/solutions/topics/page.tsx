import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadTopicTree } from "@/lib/solutions/topics";
import { addTopic, deleteTopic } from "../actions";

export default async function TopicsPage() {
  const user = await requireUser();
  if (!can(user, "solutions", "edit")) redirect("/forbidden");
  const [tree, counts] = await Promise.all([
    loadTopicTree(),
    db.solution.groupBy({ by: ["topicId"], where: { isDeleted: false }, _count: { _all: true } }),
  ]);
  const count = new Map(counts.map((c) => [c.topicId, c._count._all]));

  return (
    <div className="max-w-3xl">
      <Link href="/solutions" className="text-sm text-indigo-700 hover:underline">
        ← Solutions
      </Link>
      <PageHeader title="Solution topics" description="Organise articles into a tree of topics." />
      <Card className="divide-y divide-slate-100">
        {tree.length === 0 ? <p className="p-4 text-sm text-slate-500">No topics yet.</p> : null}
        {tree.map((t) => (
          <div key={t.id} className="flex items-center justify-between px-4 py-2 text-sm" style={{ paddingLeft: `${1 + t.depth * 1.5}rem` }}>
            <Link href={`/solutions?view=all&topic=${t.id}`} className="hover:underline">
              {t.name} <span className="text-xs text-slate-400">({count.get(t.id) ?? 0})</span>
            </Link>
            <ConfirmButton action={deleteTopic.bind(null, t.id)} label="Delete" variant="ghost" confirm={`Delete the topic ${t.name}?`} />
          </div>
        ))}
      </Card>
      <h2 className="mt-8 mb-3 font-semibold">Add topic</h2>
      <ActionForm action={addTopic} submitLabel="Add topic" className="grid max-w-2xl gap-3 sm:grid-cols-2">
        <Field label="Name" name="name">
          <Input name="name" />
          <FieldError name="name" />
        </Field>
        <Field label="Inside" name="parentId">
          <Select name="parentId" options={tree.map((t) => ({ value: t.id, label: t.path }))} placeholder="— Top level —" />
        </Field>
      </ActionForm>
    </div>
  );
}
