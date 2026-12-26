// Phase 480: what a sync from Microsoft filled in, what it left out and why. The same for the last
// run (under Sync users from Entra) and for the preview of the next one.
import Link from "next/link";
import type { ReactNode } from "react";
import { Table, Td } from "@/components/ui";
import { DETAIL_KEYS, DETAILS, MANAGER_WHY, type DetailKey, type SyncDetails } from "@/lib/auth/entra-details";
import { db } from "@/lib/db";
import { parseApprovalConfig } from "@/lib/requests/catalog";

const LINK = "text-indigo-700 hover:underline";
const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

function Part({ title, open, children }: { title: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="rounded-md border border-slate-200 bg-white px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium text-sd-title">{title}</summary>
      <div className="mt-2 space-y-2 text-slate-700">{children}</div>
    </details>
  );
}

/** The lines shown, and how many more there are. */
function Lines({ total, children }: { total: number; children: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {children}
      {total > children.length ? <li className="text-slate-500">and {total - children.length} more</li> : null}
    </ul>
  );
}

/** `names`: in a preview, the people about to be added, who have no account to look up yet. */
export async function SyncDetailsView({ details: d, preview }: { details: SyncDetails; preview?: { names: Record<string, string> } }) {
  const ids = new Set([
    ...d.managers.left.flatMap((l) => [l.id, l.managerId]),
    ...d.escalation.without.flatMap((t) => [t.id, t.managerId]),
    ...d.escalation.otherManagers.map((m) => m.id),
  ]);
  const [found, templates] = await Promise.all([
    db.user.findMany({ where: { id: { in: [...ids].filter((id): id is string => Boolean(id)) } }, select: { id: true, name: true } }),
    preview ? db.requestTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true, approvalConfig: true } }) : [],
  ]);
  const nameOf = new Map(found.map((u) => [u.id, u.name]));
  const person = (id: string) =>
    nameOf.has(id) ? (
      <Link href={`/admin/users/${id}`} className={LINK} prefetch={false}>
        {nameOf.get(id)}
      </Link>
    ) : (
      (preview?.names[id] ?? "Someone no longer in the desk")
    );
  const askManager = templates.filter((t) => parseApprovalConfig(t.approvalConfig).some((s) => s.approvers.some((a) => a.type === "manager"))).map((t) => t.name);
  const off: Partial<Record<DetailKey, boolean>> = { reportingToId: !d.managers.on, siteId: !d.offices.on };
  const open = Boolean(preview);
  const { departments, offices, escalation, managers } = d;

  return (
    <div className="space-y-3" data-sync-details="">
      <Table head={["Detail", "In Microsoft", preview ? "Would change" : "Changed"]}>
        {DETAIL_KEYS.map((k) => {
          const f = d.fields[k] ?? { has: 0, changes: 0 };
          return (
            <tr key={k} data-detail={k}>
              <Td>
                {DETAILS[k]}
                {off[k] ? <span className="text-slate-500"> (switched off)</span> : null}
              </Td>
              <Td>{off[k] && !preview ? "—" : f.has}</Td>
              <Td>{off[k] && !preview ? "—" : f.changes}</Td>
            </tr>
          );
        })}
      </Table>
      <p className="text-xs text-slate-500">In Microsoft: how many of the {people(d.people)} matched have it there. {preview ? "Would change" : "Changed"}: how many {preview ? "would get" : "got"} it here, or a newer one. A detail that is empty there is left as it is here.</p>

      {managers.leftCount ? (
        <Part title={`Managers left out: ${managers.leftCount}`} open={open}>
          <p>Reports to stays as it was for these people.</p>
          <Lines total={managers.leftCount}>
            {managers.left.map((l) => (
              <li key={l.id}>
                {person(l.id)}: the manager in Microsoft{l.why === "self" ? "" : <>, {l.managerId ? person(l.managerId) : l.manager},</>} {MANAGER_WHY[l.why]}
              </li>
            ))}
          </Lines>
        </Part>
      ) : null}

      {departments.made.length || departments.unknown.length || departments.several.length ? (
        <Part title={departments.made.length ? `Departments ${preview ? "that would be made" : "made"}: ${departments.made.length}` : `Departments left out: ${departments.unknown.length + departments.several.length}`} open={open}>
          {departments.made.length ? (
            <p>
              {preview && !departments.on ? "The desk does not have these yet. They are made once “Make departments the desk does not have yet” is on: " : "Made without a site: "}
              {departments.made.join(", ")}.
            </p>
          ) : null}
          {departments.unknown.length ? <p>The desk has no department with these names, so these people got none: {departments.unknown.map((x) => `${x.name} (${x.people})`).join(", ")}.</p> : null}
          {departments.several.length ? <p>More than one department has these names, so the desk cannot tell which: {departments.several.map((x) => `${x.name} (${x.people})`).join(", ")}.</p> : null}
        </Part>
      ) : null}

      {offices.unmatchedCount || offices.technicians ? (
        <Part title={`Offices that are not a site here: ${offices.unmatchedCount}`} open={false}>
          <p>The office is kept as text on the person. Their Site is filled in only when a site has exactly that name, and only for a requester who has no site.</p>
          {offices.unmatchedCount ? (
            <p>
              {offices.unmatched.map((x) => `${x.name} (${x.people})`).join(", ")}
              {offices.unmatchedCount > offices.unmatched.length ? ` and ${offices.unmatchedCount - offices.unmatched.length} more` : ""}.
            </p>
          ) : null}
          {offices.technicians ? <p>{people(offices.technicians)} whose office is a site here are technicians: their site decides which requests they see, so it is set by hand.</p> : null}
        </Part>
      ) : null}

      {escalation.withoutCount ? (
        <Part title={`Technicians with nobody above them for escalations: ${escalation.withoutCount} of ${escalation.technicians}`} open>
          <p className="text-amber-700">
            An escalation goes to the technician&apos;s manager, and only an active technician can receive one. {preview ? "After this sync" : "Now"} nobody above these technicians can, so theirs go to the contacts and the group in Portal settings.
          </p>
          <Lines total={escalation.withoutCount}>
            {escalation.without.map((t) => (
              <li key={t.id}>
                {person(t.id)}: {t.managerId ? <>reports to {person(t.managerId)}, who is not an active technician</> : "has nobody in Reports to"}
              </li>
            ))}
          </Lines>
          <p>Make the manager a technician, or pick another person in Reports to.</p>
        </Part>
      ) : null}

      {escalation.otherManagersCount ? (
        <Part title={`Managers who are not technicians: ${escalation.otherManagersCount}`} open={false}>
          <p>They can approve requests of the people who report to them. No escalation reaches them: it goes on to their own manager.</p>
          <Lines total={escalation.otherManagersCount}>
            {escalation.otherManagers.map((m) => (
              <li key={m.id}>
                {person(m.id)}: manager of {people(m.people)}
              </li>
            ))}
          </Lines>
        </Part>
      ) : null}

      {askManager.length ? (
        <Part title={`Request templates that ask the manager: ${askManager.length}`} open={open}>
          <p>New requests from these templates ask the requester&apos;s manager to approve, so filling in Reports to sends managers those approvals: {askManager.join(", ")}.</p>
        </Part>
      ) : null}
    </div>
  );
}
