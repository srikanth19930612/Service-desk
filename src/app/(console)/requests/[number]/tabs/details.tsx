import { ActionForm, FieldError } from "@/components/action-form";
import { AnswerList } from "@/components/question-fields";
import { Card, Field, Select, Textarea } from "@/components/ui";
import type { RequestOptions } from "@/lib/requests/options";
import { resolveRequest } from "../actions";
import type { RequestDetail } from "../detail-data";

function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-sm">{value || <span className="text-slate-400">—</span>}</dd>
    </div>
  );
}

export function DetailsTab({
  request,
  options,
  canEdit,
  canClose,
}: {
  request: RequestDetail;
  options: RequestOptions;
  canEdit: boolean;
  canClose: boolean;
}) {
  const completed = request.status.statusType === "COMPLETED";
  return (
    <div className="space-y-6">
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Item label="Request type" value={request.requestType?.name} />
          <Item label="Template" value={request.template?.name} />
          <Item label="Mode" value={request.mode?.name} />
          <Item label="Level" value={request.level?.name} />
          <Item label="Impact" value={request.impact?.name} />
          <Item label="Urgency" value={request.urgency?.name} />
          <Item label="Category" value={request.category?.name} />
          <Item label="Sub category" value={request.subCategory?.name} />
          <Item label="Item" value={request.item?.name} />
          <Item label="Site" value={request.site?.name} />
          <Item label="Department" value={request.department?.name} />
          <Item label="Group" value={request.group?.name} />
          <Item label="Emails to notify" value={request.emailsToNotify.join(", ")} />
          <Item label="Closure code" value={request.closureCode?.name} />
          <Item label="Approval" value={request.approvalStatus.replace("_", " ").toLowerCase()} />
        </dl>
        {request.impactDetails ? (
          <div className="mt-4">
            <Item label="Impact details" value={<span className="whitespace-pre-wrap">{request.impactDetails}</span>} />
          </div>
        ) : null}
        {request.closureComments ? (
          <div className="mt-4">
            <Item label="Closure comments" value={<span className="whitespace-pre-wrap">{request.closureComments}</span>} />
          </div>
        ) : null}
      </Card>

      {Array.isArray(request.answers) && request.answers.length ? (
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Requester answers</h2>
          <AnswerList answers={request.answers} />
        </Card>
      ) : null}

      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Resolution</h2>
        {canEdit && !completed ? (
          <ActionForm action={resolveRequest.bind(null, request.id)} submitLabel="Apply" className="space-y-3">
            <Field label="Resolution" name="resolution">
              <Textarea name="resolution" rows={5} defaultValue={request.resolution ?? ""} />
              <FieldError name="resolution" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Action" name="target">
                <Select
                  name="target"
                  options={[
                    { value: "save", label: "Save resolution only" },
                    ...(canClose
                      ? [
                          { value: "resolved", label: "Mark resolved (requester can reopen)" },
                          { value: "closed", label: "Close" },
                        ]
                      : []),
                  ]}
                  defaultValue={canClose ? "resolved" : "save"}
                />
              </Field>
              {canClose ? (
                <Field label="Closure code" name="closureCodeId">
                  <Select name="closureCodeId" options={options.closureCode} placeholder="— None —" defaultValue={request.closureCodeId ?? ""} />
                  <FieldError name="closureCodeId" />
                </Field>
              ) : null}
            </div>
            {canClose ? (
              <Field label="Closure comments" name="closureComments">
                <Textarea name="closureComments" rows={2} defaultValue={request.closureComments ?? ""} />
              </Field>
            ) : null}
            <FieldError name="statusId" />
            <FieldError name="categoryId" />
          </ActionForm>
        ) : (
          <p className="text-sm whitespace-pre-wrap">{request.resolution || "No resolution yet."}</p>
        )}
      </Card>
    </div>
  );
}
