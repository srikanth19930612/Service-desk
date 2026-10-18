import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { PageHeader, Table, Td } from "@/components/ui";
import { deleteReminderAction } from "@/app/(console)/reminders/actions";
import { requireUser } from "@/lib/auth/session";
import { myReminders } from "@/lib/reminders";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";

export default async function PortalReminders() {
  const user = await requireUser();
  if (!(await getSetting("portal")).requesterReminders) notFound();
  const rows = await myReminders(user.id);
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="My reminders" description="We email you at the time you chose. Set them from one of your requests." />
      <Table head={["When", "About", ""]} empty="No reminders waiting.">
        {rows.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap">{formatDateTime(r.remindAt)}</Td>
            <Td>
              {r.note}
              {r.request ? (
                <>
                  {" · "}
                  <Link href={`/portal/requests/${r.request.number}`} className="text-indigo-700 hover:underline">
                    {r.request.subject}
                  </Link>
                </>
              ) : null}
            </Td>
            <Td className="text-right">
              <ConfirmButton action={deleteReminderAction.bind(null, r.id)} label="Remove" variant="ghost" />
            </Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
