import { Button, Card, Select } from "@/components/ui";

/** "Start from a template" box on New pages: a GET form that reloads the page with ?template=. */
export function StartFromTemplate({
  templates,
  current,
  note,
  className = "mb-4 max-w-4xl p-4",
}: {
  templates: { id: string; name: string }[];
  current?: { id: string; description: string | null };
  note?: string;
  className?: string;
}) {
  if (!templates.length) return null;
  return (
    <Card className={className}>
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-medium text-slate-700">Start from a template</span>
          <Select name="template" placeholder="— No template —" defaultValue={current?.id ?? ""} options={templates.map((t) => ({ value: t.id, label: t.name }))} />
        </label>
        <Button type="submit" variant="secondary">
          Use template
        </Button>
      </form>
      {current && (current.description || note) ? <p className="mt-2 text-sm text-slate-500">{[current.description, note].filter(Boolean).join(" ")}</p> : null}
    </Card>
  );
}
