// Saving the Report settings: the form's numbers and boxes, with both date formats checked
// against the symbols reports understand.
import * as z from "zod";
import { audit } from "@/lib/audit";
import { saveSetting, SETTINGS } from "@/lib/settings";
import { toLuxonFormat } from "./format";

const px = (min: number, max: number) => z.coerce.number({ error: "Enter a number of pixels." }).int({ error: "Whole pixels." }).min(min, { error: `At least ${min}.` }).max(max, { error: `At most ${max}.` });
const pattern = z
  .string()
  .trim()
  .max(60)
  .superRefine((v, ctx) => {
    const f = toLuxonFormat(v);
    if (!f.ok) ctx.addIssue({ code: "custom", message: f.error });
  });

export const ReportSettingsForm = z.object({
  smallText: px(20, 1000),
  largeText: px(20, 1000),
  date: px(20, 1000),
  number: px(20, 1000),
  disableLinks: z.boolean(),
  emptyValue: z.string().trim().max(40, { error: "At most 40 characters." }),
  cellWidth: px(20, 500),
  cellHeight: px(10, 200),
  dateFormat: pattern,
  groupDateFormat: pattern,
  fontSize: px(6, 24),
  titleOnEveryPage: z.boolean(),
  onePerPage: z.boolean(),
});
export type ReportSettingsInput = z.input<typeof ReportSettingsForm>;

export class ReportSettingsError extends Error {
  constructor(public fieldErrors: Record<string, string[]>) {
    super("Check the highlighted fields.");
  }
}

export async function saveReportSettings(input: ReportSettingsInput, actorId: string) {
  const parsed = ReportSettingsForm.safeParse(input);
  if (!parsed.success) throw new ReportSettingsError(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const value = SETTINGS.reports.parse(parsed.data);
  await saveSetting("reports", value);
  await audit({ actorId, action: "update", entityType: "Setting.reports", changes: value });
  return value;
}
