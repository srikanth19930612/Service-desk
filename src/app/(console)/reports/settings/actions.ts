"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { formToObject, type FormState } from "@/lib/form";
import { ReportSettingsError, saveReportSettings } from "@/lib/reports/report-settings";

export async function saveReportSettingsAction(_: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin("admin.data");
  const raw = formToObject(formData);
  try {
    await saveReportSettings(
      {
        smallText: raw.smallText as string,
        largeText: raw.largeText as string,
        date: raw.date as string,
        number: raw.number as string,
        disableLinks: raw.disableLinks === "on",
        emptyValue: String(raw.emptyValue ?? ""),
        cellWidth: raw.cellWidth as string,
        cellHeight: raw.cellHeight as string,
        dateFormat: String(raw.dateFormat ?? ""),
        groupDateFormat: String(raw.groupDateFormat ?? ""),
        fontSize: raw.fontSize as string,
        titleOnEveryPage: raw.titleOnEveryPage === "on",
        onePerPage: raw.onePerPage === "on",
      },
      admin.id,
    );
  } catch (err) {
    if (err instanceof ReportSettingsError) return { error: err.message, fieldErrors: err.fieldErrors };
    throw err;
  }
  // Every report shows the new look.
  revalidatePath("/reports", "layout");
  return { ok: true, message: "Report settings saved." };
}
