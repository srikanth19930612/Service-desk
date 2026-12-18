// Phase 374: editing a custom dashboard: its name, who sees it, and its widgets. Only the owner
// edits; anyone else who may see it can copy it.
// Phase 375: links, notes and groups of widgets, each edited in its row.
// Phase 378: the dashboard's width and background, and each widget's chart where it offers one.
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { ConfirmButton } from "@/components/action-form";
import { MultiUserPicker } from "@/components/multi-user-picker";
import { Button, ButtonLink, Card, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { DASHBOARD_KEYS, DASHBOARDS, SIZE_LABEL, WIDGET_SIZES, type DashboardKey } from "@/lib/dashboard-layout";
import { dashboardFor, sharesOf } from "@/lib/dashboards/custom";
import { BACKGROUNDS, CHART_LABEL, chartOptions, WIDTHS, type ChartKind } from "@/lib/dashboards/look";
import { customKey, MAX_GROUP, MAX_NAME, MAX_REPORTS, MAX_TEXT, MAX_TITLE, MAX_URL, MAX_WIDGETS, OWNER_OF, instanceSizes, widgetDef, type Instance } from "@/lib/dashboards/instances";
import { reportsFor } from "@/lib/dashboards/reports";
import { db } from "@/lib/db";
import { dashboardScopes } from "../../../dashboard-nodes";
import { createDashboardAction, deleteDashboardAction, saveDashboardAction } from "../actions";

const VISIBILITY = [
  { value: "PRIVATE", label: "Only me", hint: "Private: no one else sees it." },
  { value: "PUBLIC", label: "Every technician", hint: "Public: listed for every technician." },
  { value: "SHARED", label: "Chosen technicians and groups", hint: "Shared: the people and technician groups chosen below." },
] as const;

const MESSAGES: Record<string, string> = {
  created: "Dashboard created. Add its widgets and choose who sees it.",
  "1": "Dashboard saved.",
  moved: "Dashboard saved, and the widget moved.",
};
const ERRORS: Record<string, string> = {
  name: "Give the dashboard a name.",
  widget: "Choose a widget to add.",
  full: `A dashboard holds at most ${MAX_WIDGETS} widgets.`,
  url: "Enter a web address that starts with https:// or http://.",
  text: "Write the note's text.",
  "group-full": `A group holds at most ${MAX_GROUP} widgets.`,
  "bad-url": "A link needs a web address that starts with https:// or http://. Nothing of the widgets was saved.",
  "bad-text": "A note needs its text. Nothing of the widgets was saved.",
  report: "Choose a report to add.",
  "reports-full": `A dashboard holds at most ${MAX_REPORTS} saved reports.`,
  "report-unavailable": "That report is not available to you.",
  // Phase 390: moving a widget to another of the person's dashboards; nothing is saved when refused.
  "move-target": "Choose another of your dashboards to move the widget to. Nothing was saved.",
  "move-full": `That dashboard already holds ${MAX_WIDGETS} widgets. Nothing was saved.`,
  "move-reports-full": `That dashboard already holds ${MAX_REPORTS} saved reports. Nothing was saved.`,
};

/** A row's name in the editor (Phase 380: a report by its name, where the owner may open it). */
function rowLabel(w: Instance, reportNames: ReadonlyMap<string, string>): string {
  if (w.kind === "report") return reportNames.get(w.reportId) ?? "Saved report";
  return w.kind === "widget" ? (widgetDef(w.key)?.label ?? w.key) : w.title;
}

/** What a row is, under its name. */
function rowKind(w: Instance): string {
  switch (w.kind) {
    case "widget":
      return `${DASHBOARDS[OWNER_OF.get(w.key)!].label} dashboard widget`;
    case "url":
      return "Link";
    case "text":
      return "Note";
    case "group":
      return `Group of ${w.children.length} widget${w.children.length === 1 ? "" : "s"}`;
    case "report":
      return "Saved report";
  }
}

/** The chart choice of a widget that counts by category (nothing for others). */
function ChartSelect({ id, widgetKey, chart, label }: { id: string; widgetKey: string; chart?: ChartKind; label: string }) {
  // Phase 388: each widget's own set (counts by category or per day).
  const offered = chartOptions(widgetKey);
  if (!offered) return null;
  return (
    <select name={`chart_${id}`} defaultValue={chart ?? offered.own} aria-label={`Chart of ${label}`} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
      {offered.options.map((k) => (
        <option key={k} value={k}>
          {CHART_LABEL[k]}
        </option>
      ))}
    </select>
  );
}

/** A choice of built-in widget, grouped by dashboard. */
function WidgetSelect({ name, offered, label }: { name: string; offered: DashboardKey[]; label: string }) {
  return (
    <label className="flex min-w-0 flex-1 flex-col text-xs font-semibold text-sd-text">
      {label}
      <select name={name} defaultValue="" className="mt-1 h-[2.375rem] rounded-lg border border-sd-input bg-white px-2 text-sm font-normal">
        <option value="">Choose a widget…</option>
        {offered.map((k) => (
          <optgroup key={k} label={`${DASHBOARDS[k].label} dashboard`}>
            {DASHBOARDS[k].widgets.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

const iconButton = "inline-flex h-8 w-8 items-center justify-center rounded-md border border-sd-border bg-white text-sd-muted hover:text-indigo-700 disabled:opacity-40";

export default async function EditDashboardPage({ params, searchParams }: PageProps<"/dashboard/custom/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const dashboard = await dashboardFor(user, id);
  if (!dashboard) notFound();
  const view = `/?dashboard=${customKey(id)}`;

  if (!dashboard.mine) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <PageHeader back={{ href: view, label: dashboard.name }} title={dashboard.name} description={`A dashboard of ${dashboard.ownerName}'s. Only they change it; you can make a copy of your own.`} />
        <Card className="p-5">
          <form action={createDashboardAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="from" value={customKey(id)} />
            <Field label="Name of your copy" name="name">
              <Input name="name" required maxLength={MAX_NAME} defaultValue={`Copy of ${dashboard.name}`.slice(0, MAX_NAME)} />
            </Field>
            <Button type="submit">Copy dashboard</Button>
          </form>
        </Card>
      </div>
    );
  }

  const scopes = dashboardScopes(user);
  const offered = DASHBOARD_KEYS.filter((k) => scopes[DASHBOARDS[k].module]);
  const [shares, groups, reports, others] = await Promise.all([
    sharesOf(id),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    reportsFor(user),
    // Phase 390: the person's other dashboards, which a widget can be moved to.
    db.dashboard.findMany({ where: { ownerId: user.id, id: { not: id } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const movedTo = sp.saved === "moved" && typeof sp.to === "string" ? others.find((o) => o.id === sp.to) : undefined;
  const reportNames = new Map(reports.map((r) => [r.id, r.name]));
  const saved = typeof sp.saved === "string" ? MESSAGES[sp.saved] : undefined;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const widgets = dashboard.widgets;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        back={{ href: view, label: dashboard.name }}
        title={`Edit ${dashboard.name}`}
        description="Every widget counts only what the person looking may see, so a shared dashboard shows each person their own numbers."
        actions={<ConfirmButton action={deleteDashboardAction.bind(null, id)} label="Delete dashboard" variant="danger" confirm={`Delete the dashboard "${dashboard.name}"? This cannot be undone.`} />}
      />
      {saved ? (
        <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
          {saved}
          {movedTo ? (
            <>
              {" "}
              <Link href={`/?dashboard=${customKey(movedTo.id)}`} className="font-medium underline">
                Open {movedTo.name}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      <form action={saveDashboardAction} className="space-y-4">
        {/* Enter in a field saves, rather than pressing the first row's buttons. */}
        <button type="submit" name="op" value="save" tabIndex={-1} aria-hidden className="sr-only">
          Save
        </button>
        <input type="hidden" name="id" value={id} />
        <Card className="space-y-4 p-5">
          <Field label="Name" name="name">
            <Input name="name" required maxLength={MAX_NAME} defaultValue={dashboard.name} />
          </Field>
          <Field label="Description" name="description">
            <Textarea name="description" maxLength={500} defaultValue={dashboard.description ?? ""} rows={2} />
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-[0.8125rem] font-semibold text-sd-text">Who sees it</legend>
            {VISIBILITY.map((v) => (
              <label key={v.value} className="flex items-start gap-2 text-sm">
                <input type="radio" name="visibility" value={v.value} defaultChecked={dashboard.visibility === v.value} className="mt-1" />
                <span>
                  <span className="font-medium">{v.label}</span>
                  <span className="block text-xs text-sd-muted">{v.hint}</span>
                </span>
              </label>
            ))}
            <div className="ml-6 space-y-3 border-l border-sd-border pl-4">
              <div>
                <span className="text-xs font-semibold text-sd-text">Technicians</span>
                <MultiUserPicker name="share_user" label="Share with technicians" initial={shares.users} />
              </div>
              {groups.length ? (
                <fieldset>
                  <legend className="text-xs font-semibold text-sd-text">Technician groups</legend>
                  <div className="mt-1 grid gap-1 sm:grid-cols-2">
                    {groups.map((g) => (
                      <label key={g.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="share_group" value={g.id} defaultChecked={shares.groupIds.includes(g.id)} />
                        {g.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <p className="text-xs text-sd-muted">Only technicians can be chosen. These apply while &ldquo;Chosen technicians and groups&rdquo; is picked.</p>
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-[0.8125rem] font-semibold text-sd-text">Look</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {(Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="width" value={k} defaultChecked={dashboard.width === k} />
                  {WIDTHS[k]}
                </label>
              ))}
            </div>
            <label className="flex max-w-xs flex-col text-xs font-semibold text-sd-text">
              Background
              <select name="background" defaultValue={dashboard.background} className="mt-1 h-[2.375rem] rounded-lg border border-sd-input bg-white px-2 text-sm font-normal">
                {(Object.keys(BACKGROUNDS) as (keyof typeof BACKGROUNDS)[]).map((k) => (
                  <option key={k} value={k}>
                    {BACKGROUNDS[k].label}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-[1rem] font-extrabold text-sd-title">Widgets</h2>
          {widgets.length === 0 ? <p className="mb-3 text-sm text-sd-muted">No widgets yet. Add some below.</p> : null}
          <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200" aria-label="Widgets on the dashboard">
            {widgets.map((w, i) => {
              const label = rowLabel(w, reportNames);
              return (
                <li key={w.id} className="space-y-2 px-3 py-2 text-sm">
                  <input type="hidden" name="w" value={w.id} />
                  <input type="hidden" name={`kind_${w.id}`} value={w.kind} />
                  {w.kind === "widget" ? <input type="hidden" name={`key_${w.id}`} value={w.key} /> : null}
                  {w.kind === "report" ? <input type="hidden" name={`report_${w.id}`} value={w.reportId} /> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{label}</span>
                      <span className="block text-xs text-sd-muted">
                        {rowKind(w)}
                        {w.kind === "report" && !reportNames.has(w.reportId) ? " that is not available to you" : ""}
                      </span>
                    </span>
                    {w.kind === "widget" ? <ChartSelect id={w.id} widgetKey={w.key} chart={w.chart} label={label} /> : null}
                    <select name={`size_${w.id}`} defaultValue={w.size} aria-label={`Width of ${label}`} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                      {instanceSizes(w).map((s) => (
                        <option key={s} value={s}>
                          {SIZE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <button type="submit" name="op" value={`up:${w.id}`} disabled={i === 0} aria-label={`Move ${label} up`} className={iconButton}>
                      <ArrowUp className="h-4 w-4" aria-hidden />
                    </button>
                    <button type="submit" name="op" value={`down:${w.id}`} disabled={i === widgets.length - 1} aria-label={`Move ${label} down`} className={iconButton}>
                      <ArrowDown className="h-4 w-4" aria-hidden />
                    </button>
                    <button type="submit" name="op" value={`remove:${w.id}`} aria-label={`Remove ${label}`} className={iconButton}>
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                  {/* Phase 390: to another of the person's own dashboards, with its width and chart. */}
                  {others.length ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select name={`move_${w.id}`} defaultValue="" aria-label={`Dashboard to move ${label} to`} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                        <option value="">Move to another dashboard…</option>
                        {others.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <button type="submit" name="op" value={`move:${w.id}`} aria-label={`Move ${label} to the chosen dashboard`} className="rounded border border-sd-border bg-white px-2 py-1 text-xs font-semibold text-sd-text hover:text-indigo-700">
                        Move
                      </button>
                    </div>
                  ) : null}
                  {w.kind === "url" ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input name={`title_${w.id}`} defaultValue={w.title} maxLength={MAX_TITLE} aria-label={`Title of ${label}`} />
                      <Input name={`url_${w.id}`} type="url" defaultValue={w.url} maxLength={MAX_URL} aria-label={`Address of ${label}`} />
                    </div>
                  ) : null}
                  {w.kind === "text" ? (
                    <div className="space-y-2">
                      <Input name={`title_${w.id}`} defaultValue={w.title} maxLength={MAX_TITLE} aria-label={`Title of ${label}`} />
                      <Textarea name={`text_${w.id}`} defaultValue={w.text} maxLength={MAX_TEXT} rows={3} aria-label={`Text of ${label}`} />
                    </div>
                  ) : null}
                  {w.kind === "group" ? (
                    <div className="space-y-2">
                      <Input name={`title_${w.id}`} defaultValue={w.title} maxLength={MAX_TITLE} aria-label={`Title of ${label}`} />
                      <ul aria-label={`Widgets in ${label}`} className="space-y-1">
                        {w.children.map((c) => {
                          const childLabel = widgetDef(c.key)?.label ?? c.key;
                          return (
                            <li key={c.id} className="flex items-center gap-2 rounded bg-slate-50 px-2 py-1">
                              <input type="hidden" name={`c_${w.id}`} value={c.id} />
                              <input type="hidden" name={`key_${c.id}`} value={c.key} />
                              <span className="min-w-0 flex-1">{childLabel}</span>
                              <ChartSelect id={c.id} widgetKey={c.key} chart={c.chart} label={childLabel} />
                              <button type="submit" name="op" value={`remove-child:${w.id}:${c.id}`} aria-label={`Remove ${childLabel} from ${label}`} className={iconButton}>
                                <X className="h-4 w-4" aria-hidden />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {w.children.length < MAX_GROUP ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <WidgetSelect name={`child_${w.id}`} offered={offered} label={`Widget to add to ${label}`} />
                          <Button type="submit" name="op" value={`add-child:${w.id}`} variant="secondary">
                            Add to group
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>

          <div className="mt-4 space-y-4">
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="mb-1 text-xs font-semibold text-sd-text">Add a widget</legend>
              <WidgetSelect name="add_key" offered={offered} label="Widget" />
              <label className="flex flex-col text-xs font-semibold text-sd-text">
                Width
                <select name="add_size" defaultValue="half" className="mt-1 h-[2.375rem] rounded-lg border border-sd-input bg-white px-2 text-sm font-normal">
                  <SizeOptions />
                </select>
              </label>
              <Button type="submit" name="op" value="add" variant="secondary">
                Add widget
              </Button>
              <p className="basis-full text-xs text-sd-muted">Rows of numbers (overviews, key numbers, My summary) are half width at least.</p>
            </fieldset>
            {/* Phase 380: a saved report the owner may open. */}
            {can(user, "reports", "view") ? (
              <fieldset className="flex flex-wrap items-end gap-2">
                <legend className="mb-1 text-xs font-semibold text-sd-text">Add a saved report</legend>
                {reports.length ? (
                  <>
                    <label className="flex min-w-0 flex-1 flex-col text-xs font-semibold text-sd-text">
                      Report
                      <select name="add_report" defaultValue="" className="mt-1 h-[2.375rem] rounded-lg border border-sd-input bg-white px-2 text-sm font-normal">
                        <option value="">Choose a report…</option>
                        {reports.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.mine ? r.name : `${r.name} (shared)`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col text-xs font-semibold text-sd-text">
                      Width
                      <select name="add_report_size" defaultValue="half" className="mt-1 h-[2.375rem] rounded-lg border border-sd-input bg-white px-2 text-sm font-normal">
                        <SizeOptions />
                      </select>
                    </label>
                    <Button type="submit" name="op" value="add-report" variant="secondary">
                      Add report
                    </Button>
                    <p className="basis-full text-xs text-sd-muted">Each person sees a report only if they may open it, with their own data.</p>
                  </>
                ) : (
                  <p className="text-sm text-sd-muted">
                    No saved reports yet.{" "}
                    <Link href="/reports/new" className="font-medium text-indigo-700 hover:underline">
                      Build a report
                    </Link>
                  </p>
                )}
              </fieldset>
            ) : null}
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="mb-1 text-xs font-semibold text-sd-text">Add a link</legend>
              <label className="flex min-w-0 flex-1 flex-col text-xs font-semibold text-sd-text">
                Link title
                <Input name="new_url_title" maxLength={MAX_TITLE} className="mt-1" />
              </label>
              <label className="flex min-w-0 flex-[2] flex-col text-xs font-semibold text-sd-text">
                Web address
                <Input name="new_url" type="url" maxLength={MAX_URL} placeholder="https://" className="mt-1" />
              </label>
              <Button type="submit" name="op" value="add-url" variant="secondary">
                Add link
              </Button>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs font-semibold text-sd-text">Add a note</legend>
              <label className="flex flex-col text-xs font-semibold text-sd-text">
                Note title
                <Input name="new_text_title" maxLength={MAX_TITLE} className="mt-1" />
              </label>
              <label className="flex flex-col text-xs font-semibold text-sd-text">
                Note text
                <Textarea name="new_text" maxLength={MAX_TEXT} rows={3} className="mt-1" />
              </label>
              <Button type="submit" name="op" value="add-text" variant="secondary">
                Add note
              </Button>
            </fieldset>
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="mb-1 text-xs font-semibold text-sd-text">Add a group of widgets, shown one at a time</legend>
              <label className="flex min-w-0 flex-1 flex-col text-xs font-semibold text-sd-text">
                Group title
                <Input name="new_group_title" maxLength={MAX_TITLE} className="mt-1" />
              </label>
              <WidgetSelect name="new_group_key" offered={offered} label="First widget of the group" />
              <Button type="submit" name="op" value="add-group" variant="secondary">
                Add group
              </Button>
            </fieldset>
          </div>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" name="op" value="save">
            Save dashboard
          </Button>
          <Button type="submit" name="op" value="view" variant="secondary">
            Save and view
          </Button>
          <ButtonLink href={view} variant="ghost">
            Cancel
          </ButtonLink>
          <Link href="/dashboard/custom/new" className="ml-auto self-center text-sm text-indigo-700 hover:underline">
            New dashboard
          </Link>
        </div>
      </form>
    </div>
  );
}

/** Phase 390: the four widths, for a widget or report about to be added (kept to those it may take when saved). */
function SizeOptions() {
  return WIDGET_SIZES.map((s) => (
    <option key={s} value={s}>
      {SIZE_LABEL[s]}
    </option>
  ));
}
