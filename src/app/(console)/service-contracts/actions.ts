"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { parseForm, zCheckbox, zIdList, zOptionalId, zOptionalText, zText, type FormState } from "@/lib/form";
import {
  cancelServiceContract,
  deleteServiceContract,
  markVisitDone,
  reinstateServiceContract,
  removeVisit,
  renewServiceContract,
  reopenVisit,
  saveServiceContract,
  saveVisit,
  serviceContractWhereFor,
} from "@/lib/service-contracts/service";
import { SERVICE_BILLING, SERVICE_CONTRACT_KINDS, type ServiceBilling, type ServiceContractKind } from "@/lib/service-contracts/terms";

// Phase 423: service contracts held with customers. Every action checks the "contracts" right
// again, and that the contract is one the person may change; ids come from the page and are
// never trusted.
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{10,40}$/i.test(v);
const REFUSED: FormState = { error: "You cannot change this service contract." };

/** A day typed into a date box (2027-04-01), kept as that day's UTC midnight. */
const zDay = (message: string) =>
  z.string({ error: message }).transform((s, ctx) => {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
    if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return d;
  });

const ContractSchema = z.object({
  customerId: z.string({ error: "Choose a customer." }).min(1, { error: "Choose a customer." }),
  name: zText(),
  kind: z.enum(Object.keys(SERVICE_CONTRACT_KINDS) as [ServiceContractKind, ...ServiceContractKind[]], { error: "Choose a kind." }),
  customerRef: zOptionalText(100),
  description: zOptionalText(10_000),
  startDate: zDay("Pick a start date."),
  endDate: zDay("Pick an end date."),
  value: zOptionalText(30),
  billing: z
    .string()
    .optional()
    .transform((v) => (v && v in SERVICE_BILLING ? (v as ServiceBilling) : null)),
  visitsPerYear: z.coerce.number({ error: "Enter a number from 0 to 52." }).int({ error: "Enter a whole number." }).min(0, { error: "Enter a number from 0 to 52." }).max(52, { error: "Enter a number from 0 to 52." }),
  allSites: zCheckbox,
  siteIds: zIdList,
  slaIds: zIdList,
  ownerId: zOptionalId,
  notifyDaysBefore: z.coerce.number({ error: "Enter a number of days from 0 to 365." }).int().min(0, { error: "Enter a number of days from 0 to 365." }).max(365, { error: "Enter a number of days from 0 to 365." }),
});

async function mayChange(user: CurrentUser, id: string, action: "edit" | "delete"): Promise<boolean> {
  if (!isId(id)) return false;
  const scope = serviceContractWhereFor(user, action);
  return Boolean(scope && (await db.serviceContract.findFirst({ where: { AND: [scope, { id }] }, select: { id: true } })));
}

export async function saveServiceContractAction(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (id ? !(await mayChange(user, id, "edit")) : !can(user, "contracts", "create")) return REFUSED;
  const parsed = parseForm(ContractSchema, formData);
  if (!parsed.ok) return parsed.state;
  const saved = await saveServiceContract(user.id, id, parsed.data);
  if ("error" in saved) return saved;
  revalidatePath("/service-contracts");
  redirect(`/service-contracts/${saved.id}`);
}

const RenewSchema = z.object({ endDate: zDay("Pick the renewal's end date."), value: zOptionalText(30) });

export async function renewServiceContractAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, id, "edit")) || !can(user, "contracts", "create")) return REFUSED;
  const parsed = parseForm(RenewSchema, formData);
  if (!parsed.ok) return parsed.state;
  const renewed = await renewServiceContract(user.id, id, parsed.data.endDate, parsed.data.value);
  if ("error" in renewed) return renewed;
  revalidatePath("/service-contracts");
  redirect(`/service-contracts/${renewed.id}`);
}

export async function cancelServiceContractAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, id, "edit"))) return REFUSED;
  await cancelServiceContract(user.id, id, String(formData.get("reason") ?? ""));
  revalidatePath("/service-contracts");
  redirect(`/service-contracts/${id}`);
}

export async function reinstateServiceContractAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, id, "edit"))) return REFUSED;
  await reinstateServiceContract(user.id, id);
  revalidatePath("/service-contracts");
  redirect(`/service-contracts/${id}`);
}

export async function deleteServiceContractAction(id: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChange(user, id, "delete"))) return REFUSED;
  const gone = await deleteServiceContract(user.id, id);
  if ("error" in gone) return { error: gone.error };
  revalidatePath("/service-contracts");
  redirect("/service-contracts");
}

/** The visit is one of this contract's, and the person may change the contract. */
async function mayChangeVisit(user: CurrentUser, contractId: string, visitId: string): Promise<boolean> {
  if (!isId(visitId) || !(await mayChange(user, contractId, "edit"))) return false;
  return Boolean(await db.serviceVisit.findFirst({ where: { id: visitId, contractId }, select: { id: true } }));
}
const back = (contractId: string): never => {
  revalidatePath(`/service-contracts/${contractId}`);
  redirect(`/service-contracts/${contractId}#visits`);
};

const VisitSchema = z.object({ plannedFor: zDay("Pick a day."), siteId: zOptionalId });

/** Plans one more visit (visitId null) or moves one that is not done yet. */
export async function saveVisitAction(contractId: string, visitId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (visitId ? !(await mayChangeVisit(user, contractId, visitId)) : !(await mayChange(user, contractId, "edit"))) return REFUSED;
  const parsed = parseForm(VisitSchema, formData);
  if (!parsed.ok) return parsed.state;
  const saved = await saveVisit(user.id, contractId, visitId, parsed.data);
  if ("error" in saved) return saved;
  return back(contractId);
}

const DoneSchema = z.object({
  doneOn: zDay("Pick the day it was done."),
  note: zOptionalText(4000),
  // "1234", "#1234" or a reference that ends in the number.
  requestNumber: z
    .string()
    .optional()
    .transform((v, ctx) => {
      const text = (v ?? "").trim();
      if (!text) return null;
      const digits = /(\d{1,9})$/.exec(text)?.[1];
      if (!digits) {
        ctx.addIssue({ code: "custom", message: "Enter the request's number." });
        return z.NEVER;
      }
      return Number(digits);
    }),
});

export async function markVisitDoneAction(contractId: string, visitId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChangeVisit(user, contractId, visitId))) return REFUSED;
  const parsed = parseForm(DoneSchema, formData);
  if (!parsed.ok) return parsed.state;
  const done = await markVisitDone(user.id, visitId, parsed.data);
  if ("error" in done) return done;
  return back(contractId);
}

export async function reopenVisitAction(contractId: string, visitId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChangeVisit(user, contractId, visitId))) return REFUSED;
  await reopenVisit(user.id, visitId);
  return back(contractId);
}

export async function removeVisitAction(contractId: string, visitId: string): Promise<FormState> {
  const user = await requireUser();
  if (!(await mayChangeVisit(user, contractId, visitId))) return REFUSED;
  const gone = await removeVisit(user.id, visitId);
  if ("error" in gone) return { error: gone.error };
  return back(contractId);
}