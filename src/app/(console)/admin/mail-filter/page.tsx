import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, PageHeader, Select, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { FILTER_KIND_LABEL } from "@/lib/mail/filter";
import { addFilterRule, deleteFilterRule, toggleFilterRule } from "./actions";

export default async function MailFilterPage() {
  await requireAdmin("admin.data");
  const rules = await db.mailFilterRule.findMany({ orderBy: [{ kind: "asc" }, { value: "asc" }] });
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader
        title="Mail filter"
        description="Incoming email that matches an active rule never becomes a new request. Replies to existing requests are not filtered. Blocked mail stays in the mailbox with the reason."
        actions={
          <Link href="/admin/mailbox?tab=received" className="text-sm text-indigo-700 hover:underline">
            Mailbox
          </Link>
        }
      />
      <Table head={["Match", "Value", "Note", "", ""]} empty="No rules: every email can become a request.">
        {rules.map((r) => (
          <tr key={r.id}>
            <Td>{FILTER_KIND_LABEL[r.kind]}</Td>
            <Td className="font-mono text-xs">{r.value}</Td>
            <Td>{r.note ?? ""}</Td>
            <Td>{r.isActive ? null : <Badge color="#94a3b8">Off</Badge>}</Td>
            <Td className="text-right whitespace-nowrap">
              <ConfirmButton action={toggleFilterRule.bind(null, r.id)} label={r.isActive ? "Turn off" : "Turn on"} variant="ghost" />
              <ConfirmButton action={deleteFilterRule.bind(null, r.id)} label="Remove" variant="ghost" />
            </Td>
          </tr>
        ))}
      </Table>
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">Add a rule</h2>
        <ActionForm action={addFilterRule} submitLabel="Add rule" className="grid gap-3 sm:grid-cols-3">
          <Field label="Match" name="kind">
            <Select name="kind" options={Object.entries(FILTER_KIND_LABEL).map(([value, label]) => ({ value, label }))} defaultValue="DOMAIN" />
            <FieldError name="kind" />
          </Field>
          <Field label="Value" name="value" hint="An address, a domain (sub-domains match too) or words.">
            <Input name="value" maxLength={200} />
            <FieldError name="value" />
          </Field>
          <Field label="Note (optional)" name="note">
            <Input name="note" maxLength={200} />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
