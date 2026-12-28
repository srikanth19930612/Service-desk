// Phase 512: who may open Passwords, what each may do and at which sites, and when they last opened one. Below
// it, the people who left and what they still know: the list to change. Part of Setup > Password manager.
import Link from "next/link";
import { ButtonLink, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/time";
import { leavers, placesText } from "@/lib/vault/access";
import { LEVELS } from "@/lib/vault/levels";

const person = (id: string) => `/admin/password-manager/access/${id}`;

export async function AccessLists() {
  const [own, byRole, last, gone] = await Promise.all([
    db.passwordAccess.findMany({ where: { user: { isActive: true, userType: "TECHNICIAN" } }, orderBy: { user: { name: "asc" } }, include: { user: { select: { id: true, name: true, email: true, totpEnabledAt: true } } } }),
    db.user.findMany({
      where: { isActive: true, userType: "TECHNICIAN", roles: { some: { role: { permissions: { some: { module: "passwords", action: "view", scope: { in: ["ALL", "SITE"] } } } } } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true, totpEnabledAt: true, roles: { select: { role: { select: { name: true, permissions: { where: { module: "passwords" }, select: { action: true, scope: true } } } } } } },
    }),
    db.credentialEvent.groupBy({ by: ["actorId"], where: { action: { in: ["SHOWN", "COPIED"] } }, _max: { at: true } }),
    leavers(),
  ]);
  const lastOf = (id: string) => last.find((l) => l.actorId === id)?._max.at ?? null;
  const rows = await Promise.all(own.map(async (a) => ({ ...a.user, what: LEVELS[a.level], where: await placesText(a), change: true })));
  for (const u of byRole) {
    if (rows.some((r) => r.id === u.id)) continue;
    const roles = u.roles.filter((r) => r.role.permissions.length);
    const held = roles.flatMap((r) => r.role.permissions);
    rows.push({
      id: u.id,
      name: u.name,
      email: u.email,
      totpEnabledAt: u.totpEnabledAt,
      what: `${held.some((p) => p.action === "edit") ? LEVELS.CHANGE : held.some((p) => p.action === "reveal") ? LEVELS.USE : "See the list, not the passwords"}, as ${roles.map((r) => r.role.name).join(" and ")}`,
      where: held.some((p) => p.scope === "ALL") ? "All sites" : "Their own site",
      change: false,
    });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const todo = gone.filter((g) => g.toChange.length);
  const done = gone.length - todo.length;

  return (
    <>
      <section data-who-has-access>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-sd-title">Who has access</h2>
            <p className="mt-0.5 text-[0.875rem] text-sd-muted">Only these people can open Passwords. Nobody else sees it in the menu.</p>
          </div>
          <ButtonLink href={person("new")}>Give access</ButtonLink>
        </div>
        <Table head={["Person", "Access", "Phone app", "Last opened one", <span key="x" className="relative"><span className="sr-only">Change</span></span>]}>
          {rows.map((r) => (
            <tr key={r.id} data-access={r.id}>
              <Td>
                <Link href={person(r.id)} className="font-semibold text-sd-title hover:text-indigo-700 hover:underline">
                  {r.name}
                </Link>
                <span className="block text-xs text-sd-muted">{r.email}</span>
              </Td>
              <Td className="min-w-48">
                {r.what}
                <span className="block text-xs text-sd-muted">{r.where}</span>
              </Td>
              <Td className="whitespace-nowrap">{r.totpEnabledAt ? "Ready" : <span className="font-semibold text-amber-700">Not set up yet</span>}</Td>
              <Td className="whitespace-nowrap">{lastOf(r.id) ? formatDateTime(lastOf(r.id)) : "Never"}</Td>
              <Td className="whitespace-nowrap">
                <Link href={person(r.id)} className="font-semibold text-indigo-700 hover:underline">
                  {r.change ? "Change" : "Open"}
                </Link>
              </Td>
            </tr>
          ))}
        </Table>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-sd-title">When someone leaves</h2>
        <p className="mb-3 mt-0.5 max-w-prose text-[0.875rem] text-sd-muted">Switch their sign-in off under Technicians and their access stops at once. The passwords stay here, and this list says which ones they still know.</p>
        {todo.length ? (
          <ul className="space-y-2.5">
            {todo.map((g) => (
              <li key={g.id} data-leaver={g.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white px-4 py-3 shadow-card">
                <p className="text-[0.875rem] text-sd-text">
                  <span className="font-semibold text-sd-title">{g.name}</span> knew {g.opened} {g.opened === 1 ? "password" : "passwords"}. {g.changed} changed since. <span className="font-semibold text-amber-700">{g.toChange.length} still to change.</span>
                  <span className="block text-xs text-sd-muted">Sign-in switched off. Last opened one {lastOf(g.id) ? `on ${formatDate(lastOf(g.id))}` : "never"}.</span>
                </p>
                <ButtonLink href={person(g.id)} variant="secondary">
                  Open the list
                </ButtonLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg bg-white px-4 py-3 text-[0.875rem] text-sd-text shadow-card">{done ? "Every password that people who left knew has been changed." : "Nobody who used Passwords has left."}</p>
        )}
      </section>
    </>
  );
}
