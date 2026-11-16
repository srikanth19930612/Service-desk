// Phase 198: a problem's, change's or release's "Add task from template", as in the reference: the
// task templates offered for that kind of record, ticked one or more at a time (Select all too),
// then Add task(s). The pages under /[problems|changes|releases]/[number]/tasks/from-template use it.
import { ActionForm } from "@/components/action-form";
import { FormScreen } from "@/components/screens";
import { SelectAll } from "@/components/select-all";
import { Card, Table, Td } from "@/components/ui";
import { addTasksFromTemplatesAction } from "@/app/(console)/work-actions";
import { workTaskTemplates } from "@/lib/work/task-templates";
import type { WorkTemplateKind } from "@/lib/work/template-tasks";

const NOUN: Record<WorkTemplateKind, string> = { problem: "problems", change: "changes", release: "releases" };

export async function WorkTemplatePicker({ kind, id, title, back }: { kind: WorkTemplateKind; id: string; title: string; back: string }) {
  const templates = await workTaskTemplates(kind);
  return (
    <FormScreen title="Add task from template" back={back}>
      <Card className="max-w-4xl p-5">
        <p className="mb-4 text-sm text-slate-500">
          Each ticked template becomes a task of {title}, with the template&apos;s title, description, type, group, priority, estimate, cost and reminder; it is due that many hours from now.
        </p>
        {templates.length ? (
          <ActionForm action={addTasksFromTemplatesAction.bind(null, kind, id)} submitLabel="Add task(s)" className="space-y-4">
            <Table head={[<SelectAll key="all" name="templateIds" label="Select all task templates" />, "Template", "Task title", "Description"]}>
              {templates.map((t) => (
                <tr key={t.id}>
                  <Td className="w-[1%]">
                    <input type="checkbox" name="templateIds" value={t.id} aria-label={`Use ${t.name}`} className="h-4 w-4 accent-indigo-600" />
                  </Td>
                  <Td className="font-medium text-slate-900">{t.name}</Td>
                  <Td>{t.title}</Td>
                  <Td className="text-slate-500">{t.description ? (t.description.length > 120 ? `${t.description.slice(0, 119)}…` : t.description) : "—"}</Td>
                </tr>
              ))}
            </Table>
          </ActionForm>
        ) : (
          <p className="text-sm text-slate-500">No task templates are offered for {NOUN[kind]}. Add them in Setup &gt; Templates &amp; Forms &gt; Task templates.</p>
        )}
      </Card>
    </FormScreen>
  );
}
