import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { db } from "@/lib/db";
import { addSiteAction } from "./actions";
import { requireNewSite } from "./right";

/** Phase 512: a new site, asked for the least it needs. Its hours and holidays are the desk's own until Setup > Sites says otherwise. */
export default async function NewSitePage() {
  await requireNewSite();
  const customers = await db.customer.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <div>
      <PageHeader back={{ href: "/passwords", label: "Passwords" }} title="New site" description="Next you add its hardware and applications." />
      <Card className="max-w-2xl p-5">
        <ActionForm action={addSiteAction} submitLabel="Add site">
          <Field label="Customer" name="customerId">
            <Select name="customerId" options={customers.map((c) => ({ value: c.id, label: c.name }))} placeholder="— None: a site of our own —" />
            <FieldError name="customerId" />
          </Field>
          <p className="!mt-1.5 text-xs text-sd-muted">
            Not in the list?{" "}
            <Link href="/admin/customers/new" className="text-indigo-700 underline">
              Add the customer first
            </Link>
            .
          </p>
          <Field label="Site name" name="name" hint="As your technicians know it, such as Sunrise Mumbai Plant.">
            <Input name="name" required maxLength={200} />
            <FieldError name="name" />
          </Field>
          <Field label="Address or note" name="description" hint="Optional.">
            <Textarea name="description" rows={2} maxLength={2000} />
            <FieldError name="description" />
          </Field>
        </ActionForm>
      </Card>
    </div>
  );
}
