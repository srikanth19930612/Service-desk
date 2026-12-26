// Phase 480: what a sync from Microsoft Entra ID filled in, what it left out and why. The last run's
// is kept with its outcome (entraSyncState) and the preview makes the same, so Setup shows both the
// same way. People of the desk are named by their id only: the page looks their names up, so a
// person anonymized since is not named by an old run.
import * as z from "zod";

/** The details a sync can fill in, in the order Setup lists them. */
export const DETAILS = {
  reportingToId: "Reports to (manager)",
  mobile: "Mobile",
  phone: "Phone (office)",
  departmentId: "Department",
  jobTitle: "Job title",
  officeLocation: "Office",
  siteId: "Site",
  company: "Company",
  city: "City",
  state: "State or province",
  country: "Country",
  streetAddress: "Street",
  postalCode: "Postal code",
  employeeId: "Employee ID",
  otherEmail: "Other mail address",
  firstName: "First name",
  lastName: "Last name",
  name: "Full name",
} as const;
export type DetailKey = keyof typeof DETAILS;
export const DETAIL_KEYS = Object.keys(DETAILS) as DetailKey[];

/** Why a person's manager in Microsoft was not put in Reports to. */
export const MANAGER_WHY = {
  disabled: "is turned off in Microsoft",
  outside: "is not among the people synced",
  not_in_desk: "has no linked account in the desk",
  off: "has a desk account that is turned off",
  self: "is the person themself",
  circle: "would make the reporting lines go round in a circle",
} as const;
export type ManagerWhy = keyof typeof MANAGER_WHY;

/** Lists are cut at this length; the counts beside them are whole. */
export const LISTED = 50;

const Named = z.object({ name: z.string(), people: z.number() });

export const SyncDetailsSchema = z.object({
  /** Desk people matched to someone in Microsoft, those about to be added included. */
  people: z.number(),
  /** Per detail: how many of them have it in Microsoft, and for how many the desk's value changes. */
  fields: z.record(z.string(), z.object({ has: z.number(), changes: z.number() })),
  managers: z.object({
    /** False: the switch is off, so managers were not read or not set. */
    on: z.boolean(),
    leftCount: z.number(),
    left: z.array(
      z.object({
        id: z.string(),
        /** The manager as a desk person, else the name Microsoft gives them. */
        managerId: z.string().nullable(),
        manager: z.string().nullable(),
        why: z.enum(Object.keys(MANAGER_WHY) as [ManagerWhy, ...ManagerWhy[]]),
      }),
    ),
  }),
  departments: z.object({
    on: z.boolean(),
    made: z.array(z.string()),
    /** Names the desk has no department for. */
    unknown: z.array(Named),
    /** Names several departments share: the desk cannot tell which. */
    several: z.array(Named),
  }),
  offices: z.object({
    on: z.boolean(),
    unmatchedCount: z.number(),
    unmatched: z.array(Named),
    /** Technicians whose office names a site: their site decides what they may see, so it is left alone. */
    technicians: z.number(),
  }),
  escalation: z.object({
    technicians: z.number(),
    withoutCount: z.number(),
    /** Active technicians with no active technician anywhere above them. */
    without: z.array(z.object({ id: z.string(), managerId: z.string().nullable() })),
    /** Managers who are not active technicians: they approve, but no escalation reaches them. */
    otherManagersCount: z.number(),
    otherManagers: z.array(z.object({ id: z.string(), people: z.number() })),
  }),
});
export type SyncDetails = z.infer<typeof SyncDetailsSchema>;
