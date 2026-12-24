import { ActionForm } from "@/components/action-form";
import { NavTabsForm } from "@/components/nav-tabs-form";
import { Card, Checkbox, Field, PageHeader, Select } from "@/components/ui";
import { ACCENTS, FONT_SIZES, NAV_BACKGROUNDS, NAV_STYLES, THEMES } from "@/lib/appearance";
import { requireAdmin } from "@/lib/auth/session";
import { parseNavLayout } from "@/lib/nav-tabs";
import { getSetting } from "@/lib/settings";
import { saveSettingsForm } from "../request-settings/actions";
import { emptyTabs } from "@/lib/nav-empty";
import { foldEmptyTabs, saveOrgTabs } from "./actions";

export default async function AppearanceAdminPage() {
  await requireAdmin("admin.organization");
  const [look, nav] = await Promise.all([getSetting("appearance"), getSetting("navigation")]);
  const empty = await emptyTabs(parseNavLayout(nav));
  return (
    <div className="space-y-6">
      <PageHeader title="Appearance and navigation" description="The look and the top tabs everyone starts with. People can change their own on My account unless you turn that off." />
      <Card className="p-5">
        <h2 className="mb-4 font-semibold">Look</h2>
        <ActionForm action={saveSettingsForm.bind(null, "appearance")} className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Theme" name="theme">
              <Select name="theme" defaultValue={look.theme} options={Object.entries(THEMES).map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Accent colour" name="accent">
              <Select name="accent" defaultValue={look.accent} options={Object.entries(ACCENTS).map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Text size" name="fontSize">
              <Select name="fontSize" defaultValue={look.fontSize} options={Object.entries(FONT_SIZES).map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Navigation menu" name="navStyle">
              <Select name="navStyle" defaultValue={look.navStyle} options={Object.entries(NAV_STYLES).map(([value, label]) => ({ value, label }))} />
            </Field>
            <Field label="Navigation background" name="navBackground">
              <Select name="navBackground" defaultValue={look.navBackground} options={Object.entries(NAV_BACKGROUNDS).map(([value, label]) => ({ value, label }))} />
            </Field>
          </div>
          <Checkbox name="allowPersonal" label="Let people choose their own look and tabs" defaultChecked={look.allowPersonal} />
        </ActionForm>
      </Card>
      <Card className="p-5">
        <h2 className="mb-1 font-semibold">Navigation tabs</h2>
        <p className="mb-3 text-sm text-slate-500">The order of the tabs at the top of the console, and which go under More. Home and Requests always stay in view.</p>
        {/* Phase 425: modules nobody has used yet crowd the menu; one press folds them away. */}
        {empty.length ? (
          <div className="mb-4 rounded-md border border-sd-border bg-slate-50 p-3" data-empty-tabs>
            <ActionForm action={foldEmptyTabs} submitLabel={empty.length === 1 ? "Move it under More" : "Move them under More"} className="space-y-2">
              <p className="text-sm text-sd-text">
                No records yet in: <span className="font-medium">{empty.map((t) => t.label).join(", ")}</span>. {empty.length === 1 ? "It" : "They"} can sit under More until you use {empty.length === 1 ? "it" : "them"}; nothing is switched off, and you can move {empty.length === 1 ? "it" : "them"} back below at any time.
              </p>
            </ActionForm>
          </div>
        ) : null}
        <NavTabsForm action={saveOrgTabs} layout={parseNavLayout(nav)} submitLabel="Save tabs" />
      </Card>
    </div>
  );
}
