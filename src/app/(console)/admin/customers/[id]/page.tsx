import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { CheckList } from "@/components/check-list";
import { Card, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { linkedNotice } from "@/lib/customers/notice";
import { linkPreview } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { choiceLabel } from "@/lib/kept-choices";
import { deleteCustomerAction, linkPeopleAction, saveCustomerAction } from "../actions";

/** Phase 421: one customer: its details, mail domains and sites, and the people and requests tied to it. */
export default async function CustomerEdit({ params, searchParams }: PageProps<"/admin/customers/[id]">) {
  await requireAdmin("admin.organization");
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
    </div>
  );
}