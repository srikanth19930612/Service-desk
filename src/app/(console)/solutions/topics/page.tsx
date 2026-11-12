import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadTopicTree } from "@/lib/solutions/topics";
import { addTopic, deleteTopic, setTopicOwnerAction } from "../actions";

export default async function TopicsPage() {
  const user = await requireUser();
  if (!can(user, "solutions", "edit")) redirect("/forbidden");
  const [tree, counts, owners, technicians] = await Promise.all([
    loadTopicTree(),
    db.solution.groupBy({ by: ["topicId"], where: { isDeleted: false }, _count: { _all: true } }),
    db.solutionTopic.findMany({ select: { id: true, ownerId: true } }),
    db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }),
  ]);
  const count = new Map(counts.map((c) => [c.topicId, c._count._all]));
  const ownerOf = new Map(owners.map((o) => [o.id, o.ownerId]));
  const techOpts = technicians.map((t) => ({ value: t.id, label: t.name }));

  return (
    <div>
      <PageHeader
        back={{ href: "/solutions", label: "Solutions" }}
        title="Solution topics"
        description="Organise articles into a tree of topics. A topic's owner hears when its solutions near or reach their review and expiry dates (Setup > Notification rules > Solution)."
      />
      <Card className="divide-y divide-slate-100">
        {tree.length === 0 ? <p className="p-4 text-sm text-slate-500">No topics yet.</p> : null}
        {tree.map((t) => (
          <div key={t.id} className="flex items-center justify-between px-4 py-2 text-sm" style={{ paddingLeft: `${1 + t.depth * 1.5}rem` }}>
            <Link href={`/solutions?view=all&topic=${t.id}`} className="hover:underline">
              {t.name} <span className="text-xs text-slate-400">({count.get(t.id) ?? 0})</span>
            </Link>
            <div className="flex items-center gap-2">
              <ActionForm action={setTopicOwnerAction.bind(null, t.id)} submitLabel="Set owner" className="flex flex-wrap items-end gap-2">
                <label className="sr-only" htmlFor={`topic-owner-${t.id}`}>
                  Owner of {t.name}
                </label>
                <Select name="ownerId" id={`topic-owner-${t.id}`} options={techOpts} placeholder="— No owner —" defaultValue={ownerOf.get(t.id) ?? ""} />
              </ActionForm>
              <ConfirmButton action={deleteTopic.bind(null, t.id)} label="Delete" variant="ghost" confirm={`Delete the topic ${t.name}?`} />
            </div>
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
        <Field label="Owner" name="ownerId">
          <Select name="ownerId" id="ownerId" options={techOpts} placeholder="— No owner —" defaultValue={user.userType === "TECHNICIAN" ? user.id : ""} />
          <FieldError name="ownerId" />
        </Field>
      </ActionForm>
    </div>
  );
}
