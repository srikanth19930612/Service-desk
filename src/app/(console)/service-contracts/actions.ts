"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import * as z from "zod";
import { can, requireUser, type CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isTimeZone } from "@/lib/date-format";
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
import {
  INVOICE_TIMING,
  LABOUR_COVER,
  RENEWAL_METHOD,
  SERVICE_BILLING,
  SERVICE_CONTRACT_KINDS,
  SPARES_COVER,
  SUPPORT_HOURS,
  TICKET_INTAKE,
  VISIT_FREQUENCY,
  type ServiceBilling,
  type ServiceContractKind,
  type VisitFrequency,
} from "@/lib/service-contracts/terms";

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

/** Phase 429: one of a step's choices, or none. */
const zChoice = <K extends string>(choices: Record<K, unknown>) =>
  z
    .string()
    .optional()
    .transform((v) => (v && v in choices ? (v as K) : null));
/** A whole number in a box that may be left empty. */
const zOptionalInt = (min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v?.trim()) return null;
      const n = Number(v.trim());
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom", message: `Enter a whole number from ${min} to ${max}.` });
        return z.NEVER;
      }
      return n;
    });
/** The values of the boxes that share a name, in page order, empty ones kept: the rows of a table. */
const zRows = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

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
  // Read only when the visits are a number a year; an empty box counts as none.
  visitsPerYear: z.coerce.number({ error: "Enter a number from 0 to 52." }).int({ error: "Enter a whole number." }).min(0, { error: "Enter a number from 0 to 52." }).max(52, { error: "Enter a number from 0 to 52." }).default(0),
  allSites: zCheckbox,
  siteIds: zIdList,
  slaIds: zIdList,
  ownerId: zOptionalId,
  notifyDaysBefore: z.coerce.number({ error: "Enter a number of days from 0 to 365." }).int().min(0, { error: "Enter a number of days from 0 to 365." }).max(365, { error: "Enter a number of days from 0 to 365." }),
  // Phase 429: the six-step form.
  contractNo: zOptionalText(100),
  agreementUrl: zOptionalText(500),
  contactName: zOptionalText(200),
  contactEmail: zOptionalText(200),
  contactPhone: zOptionalText(60),
  spareParts: zChoice(SPARES_COVER),
  labourTravel: zChoice(LABOUR_COVER),
  includedServices: zOptionalText(4000),
  exclusions: zOptionalText(4000),
  supportHours: zChoice(SUPPORT_HOURS),
  serviceTimeZone: zOptionalText(60),
  ticketIntake: zChoice(TICKET_INTAKE),
  uptimeTarget: zOptionalText(10),
  escalationNotes: zOptionalText(4000),
  slaExceptions: zOptionalText(4000),
  targetPriority: zRows,
  targetResponse: zRows,
  targetOnsite: zRows,
  targetResolution: zRows,
  /** "": no planned visits. EVEN: `visitsPerYear`, spread evenly. Else a visit frequency. */
  visitPlan: z.string().optional(),
  firstVisitOn: z.string().optional(),
  visitTeam: zOptionalText(200),
  visitPerSite: z.string().optional(),
  visitChecklist: zOptionalText(4000),
  engineersPerShift: zOptionalInt(0, 1000),
  shiftsPerDay: zOptionalInt(0, 24),
  roster: zOptionalText(4000),
  gstRate: zOptionalText(10),
  invoiceTiming: zChoice(INVOICE_TIMING),
  paymentDays: zOptionalInt(0, 3650),
  billingNotes: zOptionalText(4000),
  renewalMethod: zChoice(RENEWAL_METHOD),
  renewalOwnerId: zOptionalId,
  noticeDays: zOptionalInt(0, 3650),
  renewalNotes: zOptionalText(4000),
  assetSite: zRows,
  assetSystem: zRows,
  assetItem: zRows,
  assetQty: zRows,
  assetSerials: zRows,
});

/** A box of minutes: null when empty, NaN when it is not a whole number above 0. */
const minutes = (v: string | undefined) => (v?.trim() ? (/^\d{1,7}$/.test(v.trim()) && Number(v) > 0 ? Number(v) : Number.NaN) : null);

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
  const d = parsed.data;
  const fail = (field: string, message: string): FormState => ({ error: "Check the highlighted fields.", fieldErrors: { [field]: [message] } });

  // The priority targets: a row left empty promises nothing for that priority.
  const targets = [];
  for (const [i, priorityId] of d.targetPriority.entries()) {
    const [responseMinutes, onsiteMinutes, resolutionMinutes] = [minutes(d.targetResponse[i]), minutes(d.targetOnsite[i]), minutes(d.targetResolution[i])];
    if (responseMinutes === null && onsiteMinutes === null && resolutionMinutes === null) continue;
    if ([responseMinutes, onsiteMinutes, resolutionMinutes].some((n) => Number.isNaN(n))) return fail("targets", "Enter each time in whole minutes, such as 240.");
    if (responseMinutes === null || resolutionMinutes === null) return fail("targets", "Give a priority both its response and its resolution time, or leave its row empty.");
    if (!isId(priorityId)) return fail("targets", "Choose priorities from the list.");
    targets.push({ priorityId, responseMinutes, onsiteMinutes, resolutionMinutes });
  }

  // The equipment groups: a row with nothing typed is no group.
  const assets = [];
  for (const [i, system] of d.assetSystem.entries()) {
    const [item, qty, serials, siteId] = [d.assetItem[i] ?? "", (d.assetQty[i] ?? "").trim(), d.assetSerials[i] ?? "", d.assetSite[i] ?? ""];
    if (!system.trim() && !item.trim() && !serials.trim()) continue;
    if (qty && !/^\d{1,7}$/.test(qty)) return fail("assets", "Enter each quantity as a whole number, 1 or more.");
    if (siteId && !isId(siteId)) return fail("assets", "Choose a site from the list for the equipment.");
    assets.push({ siteId: siteId || null, system, item, quantity: qty ? Number(qty) : 1, serials });
  }

  // Visits: none, a number a year spread evenly, or by cycle from the first planned visit.
  const plan = d.visitPlan ?? "";
  const cycle = plan in VISIT_FREQUENCY ? (plan as VisitFrequency) : null;
  let firstVisitOn: Date | null = null;
  if (cycle && d.firstVisitOn?.trim()) {
    const day = d.firstVisitOn.trim();
    firstVisitOn = DAY.test(day) ? new Date(`${day}T00:00:00Z`) : null;
    if (!firstVisitOn || Number.isNaN(firstVisitOn.getTime()) || firstVisitOn.toISOString().slice(0, 10) !== day) return fail("firstVisitOn", "Pick the day of the first planned visit.");
  }
  const siteDetails = Object.fromEntries(
    d.siteIds.filter(isId).map((siteId) => [siteId, { address: String(formData.get(`siteAddress_${siteId}`) ?? ""), contact: String(formData.get(`siteContact_${siteId}`) ?? "") }]),
  );
  if (d.serviceTimeZone && !isTimeZone(d.serviceTimeZone)) return fail("serviceTimeZone", "Enter a time zone such as Asia/Kolkata.");
  const staffed = d.kind === "OM";

  const saved = await saveServiceContract(user.id, id, {
    name: d.name,
    kind: d.kind,
    customerRef: d.customerRef,
    customerId: d.customerId,
    description: d.description,
    startDate: d.startDate,
    endDate: d.endDate,
    value: d.value,
    billing: d.billing,
    visitsPerYear: cycle ? Math.round(12 / VISIT_FREQUENCY[cycle].months) : plan === "EVEN" ? d.visitsPerYear : 0,
    allSites: d.allSites,
    siteIds: d.siteIds,
    slaIds: d.slaIds,
    ownerId: d.ownerId,
    notifyDaysBefore: d.notifyDaysBefore,
    contractNo: d.contractNo,
    agreementUrl: d.agreementUrl,
    contactName: d.contactName,
    contactEmail: d.contactEmail,
    contactPhone: d.contactPhone,
    spareParts: d.spareParts,
    labourTravel: d.labourTravel,
    includedServices: d.includedServices,
    exclusions: d.exclusions,
    supportHours: d.supportHours,
    serviceTimeZone: d.serviceTimeZone,
    ticketIntake: d.ticketIntake,
    uptimeTarget: d.uptimeTarget,
    escalationNotes: d.escalationNotes,
    slaExceptions: d.slaExceptions,
    targets,
    visitFrequency: cycle,
    firstVisitOn,
    visitTeam: d.visitTeam,
    visitPerSite: d.visitPerSite !== "cycle",
    visitChecklist: d.visitChecklist,
    engineersPerShift: staffed ? d.engineersPerShift : null,
    shiftsPerDay: staffed ? d.shiftsPerDay : null,
    roster: staffed ? d.roster : null,
    gstRate: d.gstRate,
    invoiceTiming: d.invoiceTiming,
    paymentDays: d.paymentDays,
    billingNotes: d.billingNotes,
    renewalMethod: d.renewalMethod,
    renewalOwnerId: d.renewalOwnerId,
    noticeDays: d.noticeDays,
    renewalNotes: d.renewalNotes,
    siteDetails,
    assets,
  });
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