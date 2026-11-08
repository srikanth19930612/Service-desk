import Link from "next/link";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Badge, Card, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { supportAddress } from "@/lib/mail/server";
import { getSetting } from "@/lib/settings";
import { addMailAddressAction, removeMailAddressAction } from "./actions";

export default async function MailAddressesPage() {
  await requireAdmin("admin.helpdesk");
  const [mail, groups] = await Promise.all([
    getSetting("mail"),
    db.technicianGroup.findMany({ where: { email: { not: null } }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, isActive: true } }),
  ]);
  const support = await supportAddress();
  const replyTo = (a: string) => (mail.replyTo === a ? <Badge color="#4f46e5">Reply-To</Badge> : null);
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader
        title="Mail addresses"
        description="The addresses mail reaches the desk at. Added addresses must deliver to the support mailbox (an alias or a forward); mail from any of them is never turned into a request."
        actions={
          <Link href="/admin/mail-server" className="text-sm text-indigo-700 hover:underline">
            Mail server settings
          </Link>
        }
      />
      <Table head={["Email address", "Use", "", ""]}>
        <tr>
          <Td className="break-all font-mono text-xs">{support}</Td>
          <Td>Support address: mail is sent from it (Mail server settings)</Td>
          <Td>{replyTo(support)}</Td>
          <Td />
        </tr>
        {mail.addresses.map((a) => (
          <tr key={a}>
            <Td className="break-all font-mono text-xs">{a}</Td>
            <Td>Delivers to the support mailbox</Td>
            <Td>{replyTo(a)}</Td>
            <Td className="text-right">
              <ConfirmButton action={removeMailAddressAction.bind(null, a)} label="Remove" ariaLabel={`Remove ${a}`} variant="ghost" />
            </Td>
          </tr>
        ))}
      </Table>
      <Card className="p-4">
        <h2 className="mb-3 font-semibold">New email</h2>
        <ActionForm action={addMailAddressAction} submitLabel="Add address" className="grid gap-3 sm:grid-cols-2">
          <Field label="Email address" name="address">
            <Input name="address" type="email" maxLength={254} required />
            <FieldError name="address" />
          </Field>
        </ActionForm>
      </Card>
      {groups.length ? (
        <div className="space-y-2">
          <h2 className="font-semibold">Technician group addresses</h2>
          <p className="text-sm text-slate-600">Group notices are sent to these addresses. Change them on the group.</p>
          <Table head={["Group", "Email address"]}>
            {groups.map((g) => (
              <tr key={g.id}>
                <Td>
                  <Link href={`/admin/technician-groups/${g.id}`} className="text-indigo-700 hover:underline">
                    {g.name}
                  </Link>
                  {g.isActive ? null : <span className="ml-2 text-xs text-slate-500">(inactive)</span>}
                </Td>
                <Td className="break-all font-mono text-xs">{g.email}</Td>
              </tr>
            ))}
          </Table>
        </div>
      ) : null}
    </div>
  );
}
