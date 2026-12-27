import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, PageHeader, Select, Table, Td, Textarea } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { opensSetup } from "@/lib/permissions";
import { onlineTechnicians, recentBroadcasts } from "@/lib/presence";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { broadcastAction } from "./actions";

export default async function TeamPage() {
  const user = await requireUser();
  const isAdmin = opensSetup(user.grants);
  const mayBroadcast = isAdmin || can(user, "requests", "assign");
  const now = new Date();
  const { availabilityMode } = await getSetting("requests");
  const [online, groups, received, leave, marked] = await Promise.all([
    onlineTechnicians(now),
    mayBroadcast ? db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    recentBroadcasts(user.id),
    db.technicianUnavailability.findMany({
      where: { startsAt: { lte: now }, endsAt: { gt: now }, user: { isActive: true } },
      orderBy: { endsAt: "asc" },
      include: { user: { select: { name: true } }, type: { select: { name: true } } },
    }),
    // Technicians who marked themselves unavailable, when their own mark counts.
    availabilityMode === "SYSTEM"
      ? []
      : db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true, markedAvailable: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const openCounts = online.length
    ? await db.request.groupBy({
        by: ["technicianId"],
        where: { technicianId: { in: online.map((o) => o.id) }, isDeleted: false, archivedAt: null, status: { statusType: "IN_PROGRESS" } },
        _count: { _all: true },
      })
    : [];
  const openOf = (id: string) => openCounts.find((c) => c.technicianId === id)?._count._all ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Team" description="Who is online now, who is away, and messages to the team." />
      <section>
        <h2 className="mb-2 font-semibold">Online technicians ({online.length})</h2>
        <Table head={["Technician", "Groups", "Open requests", "Last active"]} empty="Nobody else is online.">
          {online.map((t) => (
            <tr key={t.id}>
              <Td>
                <span className="mr-2 inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />
                {t.name}
                {t.id === user.id ? <span className="ml-1 text-xs text-slate-500">(you)</span> : null}
              </Td>
              <Td>{t.groups.join(", ")}</Td>
              <Td className="tabular-nums">{openOf(t.id)}</Td>
              <Td>{t.lastSeenAt ? formatDateTime(t.lastSeenAt) : ""}</Td>
            </tr>
          ))}
        </Table>
      </section>

      <section>
        <h2 className="mb-2 font-semibold">Away now</h2>
        {leave.length === 0 && marked.length === 0 ? <p className="text-sm text-slate-500">Nobody is on leave.</p> : null}
        <ul className="space-y-1 text-sm">
          {marked.map((m) => (
            <li key={m.id}>{m.name} · marked unavailable</li>
          ))}
          {leave.map((e) => (
            <li key={e.id}>
              {e.user.name}
              {e.type ? ` · ${e.type.name}` : ""} · back {formatDateTime(e.endsAt)}
            </li>
          ))}
        </ul>
      </section>

      {mayBroadcast ? (
        <Card className="max-w-2xl p-4">
          <h2 className="mb-3 font-semibold">Broadcast a message</h2>
          <ActionForm action={broadcastAction} submitLabel="Send broadcast" className="space-y-3">
            <Field label="Message" name="message" hint="Shown in each technician's notification bell.">
              <Textarea name="message" rows={3} maxLength={1000} />
              <FieldError name="message" />
            </Field>
            <Field label="Send to" name="groupId">
              <Select name="groupId" options={groups.map((g) => ({ value: g.id, label: `Group: ${g.name}` }))} placeholder="All technicians" />
              <FieldError name="groupId" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}

      <section>
        <h2 className="mb-2 font-semibold">Broadcasts to me</h2>
        {received.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : null}
        <ul className="space-y-2">
          {received.map((b) => (
            <li key={b.id} className="rounded-md border border-slate-200 bg-white p-3 text-sm">
              <div className="text-xs text-slate-500">
                {b.title} · {formatDateTime(b.createdAt)}
              </div>
              <p className="mt-1 whitespace-pre-wrap">{b.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
