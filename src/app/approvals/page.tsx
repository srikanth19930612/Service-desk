import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, PageHeader, Select, Textarea } from "@/components/ui";
import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { decide } from "../(console)/requests/[number]/actions";

// Open to every signed-in user: approvers are often managers without console access.
export default async function MyApprovalsPage() {
  const user = await requireUser();
  const isTechnician = user.userType === "TECHNICIAN";
  const [settings, pending] = await Promise.all([
    getSetting("requests"),
    db.approval.findMany({
      where: { approverId: user.id, status: "PENDING", stage: { isActive: true, request: { isDeleted: false } } },
      orderBy: { createdAt: "asc" },
      include: {
        stage: { include: { request: { include: { requester: { select: { name: true } }, priority: { select: { name: true } } } } } },
      },
    }),
  ]);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Link href={isTechnician ? "/" : "/portal"} className="font-semibold text-indigo-700">
            SVNT Service Desk
          </Link>
          <UserMenu name={user.name} email={user.email} />
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <PageHeader title="My pending approvals" description={`${pending.length} waiting for your decision.`} />
        {pending.length === 0 ? <p className="text-sm text-slate-500">Nothing to approve right now.</p> : null}
        {pending.map((a) => {
          const r = a.stage.request;
          const title = `${formatRef(r, settings)} ${r.subject}`;
          return (
            <Card key={a.id} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {isTechnician ? (
                  <Link href={`/requests/${r.number}?tab=approvals`} className="font-medium text-indigo-700 hover:underline">
                    {title}
                  </Link>
                ) : (
                  <span className="font-medium">{title}</span>
                )}
                <span className="text-xs text-slate-500">
                  Stage {a.stage.stage} · requested {formatDateTime(a.createdAt)} · raised by {r.requester.name}
                  {r.priority ? ` · ${r.priority.name} priority` : ""}
                </span>
              </div>
              {r.description ? <p className="mt-2 line-clamp-6 text-sm whitespace-pre-wrap text-slate-600">{r.description}</p> : null}
              <ActionForm action={decide.bind(null, r.id, a.id)} submitLabel="Submit decision" className="mt-3 grid gap-3 sm:grid-cols-[12rem_1fr]">
                <Field label="Decision" name="decision">
                  <Select
                    name="decision"
                    options={[
                      { value: "APPROVED", label: "Approve" },
                      { value: "REJECTED", label: "Reject" },
                    ]}
                    defaultValue="APPROVED"
                  />
                </Field>
                <Field label="Comment" name="comment">
                  <Textarea name="comment" rows={2} />
                  <FieldError name="comment" />
                </Field>
              </ActionForm>
            </Card>
          );
        })}
      </main>
    </div>
  );
}
