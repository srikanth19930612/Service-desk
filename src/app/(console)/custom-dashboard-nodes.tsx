// Phase 374: the widgets of a custom dashboard for the person looking at it. Each built-in widget
// is drawn as its own dashboard draws it, with the viewer's scope (not the owner's), the site where
// that dashboard has a site filter and the group where it has a group. A widget whose records the
// viewer may not see shows that, without any number.
// Phase 375: links (opened in a new tab: the console does not frame other sites), plain-text
// notes, and groups of built-in widgets shown one at a time.
// Phase 378: each widget drawn with the chart chosen for it.
// Phase 380: saved reports, each run for the viewer and shown only if they may open it.
import { ExternalLink } from "lucide-react";
import type { CurrentUser } from "@/lib/auth/session";
import { DASHBOARDS, type DashboardKey } from "@/lib/dashboard-layout";
import { builtInWidgets, OWNER_OF, reportIdsOf, widgetDef, type Instance, type WidgetInstance } from "@/lib/dashboards/instances";
import { reportRows } from "@/lib/dashboards/reports";
import { Frame, type FrameTarget } from "./dashboard-charts";
import { GroupTabs } from "./dashboard-group-tabs";
import type { CrossKey } from "@/lib/dashboards/cross-filter";
import type { DashboardRange } from "@/lib/dashboards/range";
import { widgetNodes } from "./dashboard-nodes";
import { ReportWidget } from "./dashboard-report-widget";

export const NOT_AVAILABLE = "You do not have access to these records.";

export async function customNodes(
  user: CurrentUser,
  widgets: Instance[],
  opts: { siteId: string; groupId: string; chosen?: Record<string, unknown>; range?: DashboardRange; cross?: Partial<Record<CrossKey, string>>; frame: FrameTarget },
): Promise<(w: Instance) => React.ReactNode> {
  // Phase 378: one renderer per owning dashboard and chart chosen.
  const slot = (w: WidgetInstance) => `${OWNER_OF.get(w.key)!}|${w.chart ?? ""}`;
  const needed = new Map(builtInWidgets(widgets).map((w) => [slot(w), { d: OWNER_OF.get(w.key)! as DashboardKey, chart: w.chart }]));
  const renderers = new Map<string, (key: string) => React.ReactNode>(
    await Promise.all(
      [...needed].map(
        async ([k, { d, chart }]) =>
          [
            k,
            await widgetNodes(user, d, { siteId: DASHBOARDS[d].site ? opts.siteId : "", groupId: DASHBOARDS[d].group ? opts.groupId : "", chosen: opts.chosen, range: opts.range, cross: d === "helpdesk" || d === "activities" ? opts.cross : undefined, frame: opts.frame, chart }),
          ] as const,
      ),
    ),
  );
  const reports = await reportRows(reportIdsOf(widgets));
  const builtIn = (w: WidgetInstance) => {
    const node = renderers.get(slot(w))?.(w.key);
    if (node) return node;
    return (
      <Frame title={widgetDef(w.key)?.label ?? "Widget"} dashboard={opts.frame}>
        <p className="text-[0.8125rem] text-sd-muted">{NOT_AVAILABLE}</p>
      </Frame>
    );
  };
  return function customWidget(w: Instance) {
    switch (w.kind) {
      case "widget":
        return builtIn(w);
      case "url": {
        const host = new URL(w.url).host;
        return (
          <Frame title={w.title} dashboard={opts.frame}>
            <p className="break-all text-[0.8125rem] text-sd-muted">{w.url}</p>
            <a
              href={w.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              referrerPolicy="no-referrer"
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[0.8125rem] font-semibold text-white hover:bg-indigo-700"
            >
              Open {host}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Frame>
        );
      }
      case "text":
        return (
          <Frame title={w.title} dashboard={opts.frame}>
            <p className="whitespace-pre-wrap break-words text-[0.875rem] text-sd-text">{w.text}</p>
          </Frame>
        );
      case "report":
        return <ReportWidget user={user} report={reports.get(w.reportId)} frame={opts.frame} />;
      case "group":
        return (
          <GroupTabs title={w.title} labels={w.children.map((c) => widgetDef(c.key)?.label ?? c.key)}>
            {w.children.map((c) => (
              <div key={c.id} className="h-full">
                {builtIn(c)}
              </div>
            ))}
          </GroupTabs>
        );
    }
  };
}
