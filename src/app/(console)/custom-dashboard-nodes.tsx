// Phase 374: the widgets of a custom dashboard for the person looking at it. Each widget is drawn
// as its own built-in dashboard draws it, with the viewer's scope (not the owner's), the site where
// that dashboard has a site filter and the group where it has a group. A widget whose records the
// viewer may not see shows that, without any number.
import type { CurrentUser } from "@/lib/auth/session";
import { DASHBOARDS, type DashboardKey } from "@/lib/dashboard-layout";
import { OWNER_OF, widgetDef, type WidgetInstance } from "@/lib/dashboards/instances";
import { Frame, type FrameTarget } from "./dashboard-charts";
import { widgetNodes } from "./dashboard-nodes";

export const NOT_AVAILABLE = "You do not have access to these records.";

export async function customNodes(
  user: CurrentUser,
  widgets: WidgetInstance[],
  opts: { siteId: string; groupId: string; trend?: unknown; frame: FrameTarget },
): Promise<(w: WidgetInstance) => React.ReactNode> {
  const owners = [...new Set(widgets.map((w) => OWNER_OF.get(w.key)!))];
  const renderers = new Map<DashboardKey, (key: string) => React.ReactNode>(
    await Promise.all(
      owners.map(
        async (d) =>
          [
            d,
            await widgetNodes(user, d, { siteId: DASHBOARDS[d].site ? opts.siteId : "", groupId: DASHBOARDS[d].group ? opts.groupId : "", trend: opts.trend, frame: opts.frame }),
          ] as const,
      ),
    ),
  );
  return function customWidget(w: WidgetInstance) {
    const node = renderers.get(OWNER_OF.get(w.key)!)?.(w.key);
    if (node) return node;
    return (
      <Frame title={widgetDef(w.key)?.label ?? "Widget"} dashboard={opts.frame}>
        <p className="text-[0.8125rem] text-sd-muted">{NOT_AVAILABLE}</p>
      </Frame>
    );
  };
}
