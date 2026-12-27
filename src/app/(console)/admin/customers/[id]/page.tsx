import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CheckList } from "@/components/check-list";
import Image from "next/image";
import Link from "next/link";
import { Badge, ButtonLink, Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { can, requireAdmin } from "@/lib/auth/session";
import { dayText } from "@/lib/history-values";
import { SERVICE_CONTRACT_STATE_LABEL, serviceContractRef, serviceContractState } from "@/lib/service-contracts/terms";
import { ACCENTS } from "@/lib/appearance";
import { customerLogoUrl } from "@/lib/customers/look";
import { linkedNotice } from "@/lib/customers/notice";
import { linkPreview } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { choiceLabel } from "@/lib/kept-choices";
import { deleteCustomerAction, linkPeopleAction, saveCompanyViewersAction, saveCustomerAction, saveCustomerLookAction } from "../actions";

/** Phase 421: one customer: its details, mail domains and sites, and the people and requests tied to it. */
export default async function CustomerEdit({ params, searchParams }: PageProps<"/admin/customers/[id]">) {
  const user = await requireAdmin("admin.organization");
  const { id } = await params;
  const linked = linkedNotice((await searchParams).linked);
  const isNew = id === "new";
  const customer = isNew
    ? null
    : await db.customer.findUnique({
        where: { id },
        include: { domains: { select: { domain: true }, orderBy: { domain: "asc" } }, sites: { select: { id: true } }, _count: { select: { people: true, requests: true } } },
      });
  if (!isNew && !customer) notFound();
  // Phase 423: the service contracts held with this customer, for those who may see contracts.
  const contracts =
    customer && can(user, "contracts", "view")
      ? await db.serviceContract.findMany({ where: { customerId: customer.id }, orderBy: [{ endDate: "desc" }, { number: "desc" }], take: 20, select: { id: true, number: true, name: true, startDate: true, endDate: true, canceledAt: true, notifyDaysBefore: true } })
      : null;
  const [technicians, sites, waiting] = await Promise.all([
    db.user.findMany({
      where: { userType: "TECHNICIAN", OR: [{ isActive: true }, ...(customer?.accountManagerId ? [{ id: customer.accountManagerId }] : [])] },
      orderBy: { name: "asc" },
      select: { id: true, name: true, isActive: true },
    }),
    // A site belongs to one customer: the free ones and this customer's own.
    db.site.findMany({ where: { OR: [{ customerId: null }, ...(customer ? [{ customerId: customer.id }] : [])] }, orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    customer ? linkPreview(customer.id) : null,
  ]);
  // Phase 500: its people, to choose who reads the whole company's requests (a right over people).
  const people =
    customer && can(user, "admin.users", "manage")
      ? await db.user.findMany({ where: { customerId: customer.id, userType: "REQUESTER", anonymizedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, isActive: true, requestViewScope: true }, take: 1000 })
      : null;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    <div>
      <PageHeader
        back={{ href: "/admin/customers", label: "Customers" }}
        title={isNew ? "New customer" : customer!.name}
        actions={!isNew ? <ConfirmButton action={deleteCustomerAction.bind(null, id)} label="Delete" variant="danger" confirm="Delete this customer?" /> : null}
      />
      {linked ? (
        <p role="status" className="mb-4 max-w-3xl rounded-md border border-green-200 bg-green-50 px-3 py-2 text-[0.8125rem] text-green-800">
          {linked}
        </p>
      ) : null}
      <ActionForm action={saveCustomerAction.bind(null, isNew ? null : id)}>
        <Field label="Name" name="name">
          <Input name="name" defaultValue={customer?.name} required />
          <FieldError name="name" />
        </Field>
        <Field label="Short name" name="code" hint="Optional. A short form for lists and reports.">
          <Input name="code" defaultValue={customer?.code ?? undefined} maxLength={40} />
          <FieldError name="code" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={customer?.description ?? undefined} />
        </Field>
        <Field label="Account manager" name="accountManagerId" hint="The technician who looks after this customer.">
          <Select
            name="accountManagerId"
            options={technicians.map((t) => ({ value: t.id, label: choiceLabel(t.name, t.isActive) }))}
            placeholder="— None —"
            defaultValue={customer?.accountManagerId ?? ""}
          />
          <FieldError name="accountManagerId" />
        </Field>
        <Field
          label="Mail domains"
          name="domains"
          hint="One on a line, like acme.com. Someone who writes from one of these belongs to this customer; its subdomains count too. Public mail services such as gmail.com cannot be used."
        >
          <Textarea name="domains" rows={3} defaultValue={customer?.domains.map((d) => d.domain).join("\n")} />
          <FieldError name="domains" />
        </Field>
        <Field label="Sites" name="siteIds" id="customer-sites" hint="This customer's locations. A site belongs to one customer; sites of other customers are not listed.">
          <CheckList
            id="customer-sites"
            name="siteIds"
            label="Sites"
            options={sites.map((s) => ({ value: s.id, label: choiceLabel(s.name, s.isActive) }))}
            defaultValue={customer?.sites.map((s) => s.id) ?? []}
            empty="Every site already belongs to a customer."
          />
          <FieldError name="siteIds" />
        </Field>
        <Checkbox name="isActive" label="Active" defaultChecked={customer?.isActive ?? true} />
      </ActionForm>

      {customer && waiting ? (
        <Card className="mt-6 p-5">
          <h2 className="text-base font-semibold text-sd-title">People and requests</h2>
          <p className="mt-1 text-sm text-sd-text">
            {plural(customer._count.people, "person belongs", "people belong")} to this customer, and {plural(customer._count.requests, "request is", "requests are")} marked with it.
          </p>
          {waiting.people || waiting.requests ? (
            <>
              <p className="mt-3 text-sm text-sd-text">
                Waiting: {plural(waiting.people, "requester writes", "requesters write")} from its mail domains and {waiting.people === 1 ? "has" : "have"} no customer yet, and{" "}
                {plural(waiting.requests, "request", "requests")} of its people and sites {waiting.requests === 1 ? "names" : "name"} no customer.
              </p>
              <div className="mt-3">
                <ConfirmButton
                  action={linkPeopleAction.bind(null, customer.id)}
                  label="Link people"
                  confirm={`Tie ${plural(waiting.people, "person", "people")} and ${plural(waiting.requests, "request", "requests")} to ${customer.name}? Nothing that already has a customer is changed.`}
                />
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-sd-text">Nobody is waiting to be linked: everyone who writes from its mail domains already has a customer.</p>
          )}
        </Card>
      ) : null}

      {customer ? (
        <Card className="mt-6 p-5" data-customer-look>
          <h2 className="text-base font-semibold text-sd-title">Look of the portal for its people</h2>
          <p className="mt-1 text-sm text-sd-text">People of {customer.name} see this logo and colour in the portal. The sign-in page and the emails keep the desk&apos;s own.</p>
          <ActionForm action={saveCustomerLookAction.bind(null, customer.id)} className="mt-3 max-w-3xl space-y-4">
            <Field label="Logo" name="logo" hint="PNG, JPEG, GIF or WebP, 512 KB at most. Without one, the desk's logo shows.">
              {customer.logoKey ? (
                <div className="mb-2 flex items-center gap-3">
                  <Image src={customerLogoUrl(customer.id, customer.logoKey)} alt="Current logo" width={192} height={40} unoptimized className="h-10 w-auto max-w-[12rem] rounded border border-slate-200 bg-white object-contain p-1" />
                  <Checkbox name="removeLogo" label="Remove the logo" />
                </div>
              ) : null}
              <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="block text-sm" />
              <FieldError name="logo" />
            </Field>
            <Field label="Colour" name="accent" hint="Someone who picked a colour of their own in My account keeps it.">
              <Select name="accent" defaultValue={customer.accent ?? ""} options={[{ value: "", label: "The desk's colour" }, ...Object.entries(ACCENTS).map(([value, label]) => ({ value, label }))]} />
              <FieldError name="accent" />
            </Field>
          </ActionForm>
        </Card>
      ) : null}

      {people?.length ? (
        <Card className="mt-6 p-5" data-company-viewers>
          <h2 className="text-base font-semibold text-sd-title">Who sees all of the company&apos;s requests</h2>
          <p className="mt-1 text-sm text-sd-text">
            People ticked here can read every request of {customer!.name} in the portal, at all its sites. They cannot reply to, close or cancel a colleague&apos;s request. While the Contracts tab is ticked in the portal settings, they also read its running service contracts and visits, without prices or internal notes. Everyone else follows the portal settings.
          </p>
          <ActionForm action={saveCompanyViewersAction.bind(null, customer!.id)} className="mt-3 max-w-3xl space-y-4">
            <CheckList
              id="company-viewers"
              name="viewerIds"
              label="Who sees all of the company's requests"
              options={people.map((p) => ({ value: p.id, label: choiceLabel(`${p.name} (${p.email})`, p.isActive) }))}
              defaultValue={people.filter((p) => p.requestViewScope === "customer").map((p) => p.id)}
            />
          </ActionForm>
        </Card>
      ) : null}

      {customer && contracts ? (
        <Card className="mt-6 p-5" data-customer-contracts>
          <h2 className="text-base font-semibold text-sd-title">Service contracts</h2>
          {contracts.length ? (
            <ul className="mt-2 space-y-1 text-sm text-sd-text">
              {contracts.map((c) => {
                const state = SERVICE_CONTRACT_STATE_LABEL[serviceContractState(c)];
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/service-contracts/${c.id}`} className="font-medium text-indigo-700 hover:underline">
                      {serviceContractRef(c.number)} {c.name}
                    </Link>
                    <span className="text-sd-muted">
                      {dayText(c.startDate)} to {dayText(c.endDate)}
                    </span>
                    <Badge color={state.color}>{state.label}</Badge>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-sd-text">No service contract with this customer yet.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {can(user, "contracts", "create") ? (
              <ButtonLink href={`/service-contracts/new?customer=${customer.id}`} variant="secondary">
                New contract
              </ButtonLink>
            ) : null}
            {/* Phase 424: last month for this customer, laid out for paper. */}
            {can(user, "reports", "view") ? (
              <ButtonLink href={`/print/customers/${customer.id}/service-report`} variant="secondary" target="_blank">
                Monthly service report
              </ButtonLink>
            ) : null}
          </div>
        </Card>
      ) : null}
    </div>
  );
}