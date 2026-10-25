import { ActionForm, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { formatReportDate } from "@/lib/reports/format";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { saveReportSettingsAction } from "./actions";

/** The symbols a date format may use, as the reference lists them. */
const SYMBOLS: [string, string, string][] = [
  ["d", "Day in month", "d » 3, dd » 03"],
  ["M", "Month", "M » 7, MM » 07, MMM » Jul, MMMM » July"],
  ["y", "Year", "yy » 26, yyyy » 2026"],
  ["h", "Hour (1-12)", "h » 3, hh » 03"],
  ["H", "Hour (0-23)", "H » 15, HH » 15"],
  ["m", "Minutes", "m » 5, mm » 05"],
  ["s", "Seconds", "s » 9, ss » 09"],
  ["E", "Day of the week", "EEE » Tue, EEEE » Tuesday"],
  ["a", "AM / PM", "a » PM"],
  ["z", "Time zone", "z » GMT+5:30, zzzz » India Standard Time"],
];

const sectionHead = "mb-3 w-full border-b border-sd-border pb-1 text-[0.8667rem] font-semibold text-sd-title";

function Px({ name, label, value }: { name: string; label: string; value: number }) {
  return (
    <Field label={label} name={name}>
      <div className="flex items-center gap-2">
        <div className="w-24">
          <Input name={name} type="number" min={1} defaultValue={value} />
        </div>
        <span className="text-sm text-slate-500">px</span>
      </div>
      <FieldError name={name} />
    </Field>
  );
}

export default async function ReportSettingsPage() {
  await requireAdmin("admin.data");
  const s = await getSetting("reports");
  const now = new Date();
  return (
    <div className="space-y-4">
      <PageHeader
        back={{ href: "/reports", label: "Reports" }}
        title="Report settings"
        description="How every report shows its results: column widths, links, empty values and dates, and how it prints. Exports stay as they are, for spreadsheets."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,34rem)_1fr]">
        <ActionForm action={saveReportSettingsAction} submitLabel="Update" className="space-y-5">
          <fieldset>
            <legend className={sectionHead}>Tabular column size</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Px name="smallText" label="Small text" value={s.smallText} />
              <Px name="largeText" label="Large text (subjects, titles, descriptions)" value={s.largeText} />
              <Px name="date" label="Date" value={s.date} />
              <Px name="number" label="Number" value={s.number} />
            </div>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className={sectionHead}>General settings</legend>
            <Checkbox name="disableLinks" label="Disable links in report" defaultChecked={s.disableLinks} />
            <Checkbox name="onePerPage" label="One group per page (printed lists grouped by a field)" defaultChecked={s.onePerPage} />
            <Field label="Replace empty value as" name="emptyValue" hint="Shown for empty cells and for records without the grouped value. Leave empty to keep the group's own word (such as Unassigned).">
              <Input name="emptyValue" maxLength={40} defaultValue={s.emptyValue} />
              <FieldError name="emptyValue" />
            </Field>
          </fieldset>
          <fieldset>
            <legend className={sectionHead}>Matrix column size</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Px name="cellWidth" label="Cell width" value={s.cellWidth} />
              <Px name="cellHeight" label="Cell height" value={s.cellHeight} />
            </div>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className={sectionHead}>Date format</legend>
            <Field label="Format" name="dateFormat" hint={`Now: ${formatReportDate(now, s.dateFormat, appTimeZone())}`}>
              <Input name="dateFormat" maxLength={60} defaultValue={s.dateFormat} />
              <FieldError name="dateFormat" />
            </Field>
            <Field label="Group date format" name="groupDateFormat" hint={`For days and weeks in reports over time. Now: ${formatReportDate(now, s.groupDateFormat, appTimeZone())}`}>
              <Input name="groupDateFormat" maxLength={60} defaultValue={s.groupDateFormat} />
              <FieldError name="groupDateFormat" />
            </Field>
          </fieldset>
          <fieldset className="space-y-3">
            <legend className={sectionHead}>Other settings (printed reports)</legend>
            <Px name="fontSize" label="Font size" value={s.fontSize} />
            <Checkbox name="titleOnEveryPage" label="Title on every page" defaultChecked={s.titleOnEveryPage} />
          </fieldset>
        </ActionForm>
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-sd-title">Date format symbols</h2>
          <p className="text-sm text-slate-600">Put words in single quotes, such as dd MMM yyyy &apos;at&apos; HH:mm.</p>
          <Table head={["Symbol", "Meaning", "Example"]}>
            {SYMBOLS.map(([sym, meaning, example]) => (
              <tr key={sym}>
                <Td className="font-mono">{sym}</Td>
                <Td>{meaning}</Td>
                <Td className="text-xs">{example}</Td>
              </tr>
            ))}
          </Table>
        </section>
      </div>
    </div>
  );
}
