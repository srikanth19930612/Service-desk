import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { Card, PageHeader, Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { formatDate, formatTime } from "@/lib/time";
import { passwordsKnownBy } from "@/lib/vault/access";
import { kindLabel } from "@/lib/vault/kinds";
import { freshUntil } from "@/lib/vault/service";
import { requireVault } from "@/lib/vault/session";
import { UnlockBar } from "@/app/(console)/passwords/vault-ui";
import { takeAccessAction } from "../actions";
import { AccessForm } from "../access-form";

/** Phase 512: one person's access: what they may do and where, what they know today, and taking it away. "new" gives it to someone. */
export default async function PersonAccessPage({ params }: PageProps<"/admin/password-manager/access/[userId]">) {
  const { userId } = await params;
  const { actor, canGive } = await requireVault("view");
  if (!canGive) redirect("/forbidden");
  const isNew = userId === "new";
  const [until, me, person, technicians, customers, loose] = await Promise.all([
    freshUntil(actor),
    db.user.findUnique({ where: { id: actor.id }, select: { totpEnabledAt: true } }),
    isNew
      ? null
      : db.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, isActive: true, userType: true, totpEnabledAt: true, passwordAccess: true, roles: { select: { role: { select: { name: true, permissions: { where: { module: "passwords" }, select: { action: true } } } } } } },
        }),
    isNew ? db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN", passwordAccess: null }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }) : [],
    db.customer.findMany({ where: { isActive: true, sites: { some: { isActive: true } } }, orderBy: { name: "asc" }, select: { id: true, name: true, sites: { where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } } } }),
    db.site.findMany({ where: { isActive: true, customerId: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!isNew && !person) notFound();
  const known = person ? await passwordsKnownBy(person.id) : null;
  const access = person?.passwordAccess ?? null;
  const byRole = person?.roles.filter((r) => r.role.permissions.length).map((r) => r.role.name) ?? [];
  const first = person?.name.split(" ")[0] ?? "";
  const open = until?.toISOString() ?? null;

  return (
    <div>
      <PageHeader
        back={{ href: "/admin/password-manager", label: "Password manager" }}
        title={person ? person.name : "Give access"}
        description={person ? (person.isActive ? undefined : "Sign-in switched off: no way into Passwords.") : "Choose a technician, what they may do and which sites they see."}
        actions={access && person?.isActive ? <ConfirmButton action={takeAccessAction.bind(null, person.id)} label="Take access away" confirm={`Take ${person.name}'s access away? They are out of Passwords at once. The passwords stay.`} /> : null}
      />
      {!person || person.isActive ? <UnlockBar until={open} time={formatTime(until)} appReady={!!me?.totpEnabledAt} forAccess /> : null}
      {byRole.length ? (
        <p className="mb-4 max-w-3xl rounded-md border border-sd-border bg-white px-3 py-2.5 text-[0.8125rem] text-sd-text">
          {first} already has access through the role {byRole.join(" and ")}. What you choose here comes on top; to take the role&apos;s part away, change their roles under{" "}
          <Link href={`/admin/users/${person!.id}`} className="text-indigo-700 underline">
            Technicians
          </Link>
          .
        </p>
      ) : null}
      {person && !person.totpEnabledAt && person.isActive ? <p className="mb-4 max-w-3xl text-[0.8125rem] text-amber-700">{first} has not set up a phone app yet. Passwords open for them once they have, under My account.</p> : null}
      {!person || (person.isActive && person.userType === "TECHNICIAN") ? (
        <Card className="max-w-3xl p-5">
          <AccessForm
            person={person ? { id: person.id, name: person.name } : null}
            technicians={technicians}
            access={access ? { level: access.level, allSites: access.allSites, customerIds: access.customerIds, siteIds: access.siteIds } : null}
            customers={customers}
            loose={loose}
            unlocked={!!open}
          />
        </Card>
      ) : null}

      {person && known ? (
        <section className="mt-7">
          <h2 className="text-lg font-semibold text-sd-title">{person.isActive ? `Passwords ${first} knows today` : `Passwords to change: ${known.toChange.length}`}</h2>
          <p className="mb-3 mt-0.5 max-w-prose text-[0.875rem] text-sd-muted">
            {person.isActive
              ? `If ${first} leaves, these are the ones to change.`
              : known.toChange.length
                ? `${first} opened or set these, and nobody has changed them since. Each leaves this list when its password is changed.`
                : `Nothing left to do: every password ${first} knew has been changed.`}
          </p>
          {known.toChange.length ? (
            <Table head={["Name", "Type", "Customer and site", "User name", "Known since"]}>
              {known.toChange.map((c) => (
                <tr key={c.id}>
                  <Td>
                    <Link href={`/passwords/${c.id}`} className="font-semibold text-sd-title hover:text-indigo-700 hover:underline">
                      {c.systemName}
                    </Link>
                  </Td>
                  <Td>{kindLabel(c.kind)}</Td>
                  <Td>{[c.customer, c.site].filter((v, i, all) => v && all.indexOf(v) === i).join(" / ") || "—"}</Td>
                  <Td>{c.username ?? "—"}</Td>
                  <Td className="whitespace-nowrap">{formatDate(c.knownSince)}</Td>
                </tr>
              ))}
            </Table>
          ) : person.isActive ? (
            <p className="text-[0.875rem] text-sd-text">None so far.</p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
