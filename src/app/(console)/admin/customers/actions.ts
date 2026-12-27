"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { requireAdmin } from "@/lib/auth/session";
import { parseDomains } from "@/lib/customers/domains";
import { saveCustomerLook } from "@/lib/customers/look";
import { linkedParam, madeParam } from "@/lib/customers/notice";
import { customersFromSites, deleteCustomer, giveDomain, linkPeople, saveCompanyViewers, saveCustomer } from "@/lib/customers/service";
import { InstanceError } from "@/lib/instance";
import { parseForm, zCheckbox, zIdList, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";

const CustomerSchema = z.object({
  name: zText(),
  code: zOptionalText(40),
  description: zOptionalText(),
  accountManagerId: zOptionalId,
  domains: zOptionalText(5000),
  siteIds: zIdList,
  isActive: zCheckbox,
});

export async function saveCustomerAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const parsed = parseForm(CustomerSchema, formData);
  if (!parsed.ok) return parsed.state;
  const { domains, bad } = parseDomains(parsed.data.domains);
  if (bad.length) return { error: "Check the highlighted fields.", fieldErrors: { domains: [`Not a mail domain: ${bad.slice(0, 5).join(", ")}. Write it like acme.com.`] } };
  const saved = await saveCustomer(user.id, id, { ...parsed.data, domains });
  if ("error" in saved) return saved;
  revalidatePath("/admin/customers");
  redirect(`/admin/customers/${saved.id}`);
}

export async function deleteCustomerAction(id: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const r = await deleteCustomer(user.id, id);
  if ("error" in r) return { error: r.error };
  revalidatePath("/admin/customers");
  redirect("/admin/customers");
}

/** Ties to the customer the requesters who write from its mail domains, and marks their requests. */
export async function linkPeopleAction(id: string): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const r = await linkPeople(user.id, id);
  revalidatePath("/admin/customers");
  // The button goes once nobody is waiting, so the page it lands on says what was done.
  redirect(`/admin/customers/${id}?linked=${linkedParam(r)}`);
}

/** Phase 500: which of the customer's people read all of its requests in the portal. A change to people, so it needs that right too. */
export async function saveCompanyViewersAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin("admin.organization");
  const user = await requireAdmin("admin.users");
  const parsed = parseForm(z.object({ viewerIds: zIdList }), formData);
  if (!parsed.ok) return parsed.state;
  const r = await saveCompanyViewers(user.id, id, parsed.data.viewerIds);
  revalidatePath(`/admin/customers/${id}`);
  return { ok: true, message: r.changed ? `Saved. ${r.viewers} of its people ${r.viewers === 1 ? "sees" : "see"} all of the company's requests.` : "Nothing changed." };
}

/** Phase 503: the customer's own logo and colour in the portal. */
export async function saveCustomerLookAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const file = formData.get("logo");
  const logo = file instanceof File && file.size > 0 ? { name: file.name, data: new Uint8Array(await file.arrayBuffer()) } : null;
  try {
    await saveCustomerLook(user.id, id, { accent: String(formData.get("accent") ?? ""), logo, removeLogo: formData.get("removeLogo") === "on" });
  } catch (err) {
    if (err instanceof InstanceError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  revalidatePath(`/admin/customers/${id}`);
  return { ok: true, message: "Saved. Its people see it from their next page on." };
}

/** Mail domains without a customer: gives one to the customer picked. */
export async function giveDomainAction(domain: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const customerId = String(formData.get("customerId") ?? "");
  if (!customerId) return { fieldErrors: { customerId: ["Choose a customer."] } };
  const r = await giveDomain(user.id, customerId, domain);
  if ("error" in r) return { error: r.error };
  revalidatePath("/admin/customers");
  // The row goes with the domain, so the page it lands on says what was done.
  redirect(`/admin/customers/domains?linked=${linkedParam(r)}`);
}

/** Makes a customer from each ticked site. */
export async function fromSitesAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireAdmin("admin.organization");
  const siteIds = formData.getAll("siteIds").map(String).filter(Boolean);
  if (!siteIds.length) return { error: "Tick at least one site." };
  if (formData.get("confirm") !== "on") return { fieldErrors: { confirm: ["Tick the box to say you have read what this changes."] } };
  const r = await customersFromSites(user.id, siteIds);
  revalidatePath("/admin/customers");
  revalidatePath("/admin/customers/from-sites");
  redirect(`/admin/customers?made=${madeParam(r)}`);
}