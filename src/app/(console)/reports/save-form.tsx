import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input } from "@/components/ui";
import type { ReportConfig } from "@/lib/reports/config";
import { saveReport } from "./actions";

export function SaveReportForm({ id, config, name, description, isShared, submitLabel }: { id: string | null; config: ReportConfig; name?: string; description?: string | null; isShared?: boolean; submitLabel: string }) {
  return (
    <Card className="p-4">
      <ActionForm action={saveReport.bind(null, id)} submitLabel={submitLabel} className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
        <input type="hidden" name="config" value={JSON.stringify(config)} />
        <Field label="Report name" name="name" id="report-name">
          <Input name="name" id="report-name" defaultValue={name ?? ""} />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description" id="report-description">
          <Input name="description" id="report-description" defaultValue={description ?? ""} />
        </Field>
        <Checkbox name="isShared" label="Share with everyone who can use reports" defaultChecked={isShared} />
      </ActionForm>
    </Card>
  );
}
