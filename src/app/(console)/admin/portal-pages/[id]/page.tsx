import { notFound } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { cleanColumns, cleanWidgets, PAGE_COLUMNS, PORTAL_WIDGET_KEYS, PORTAL_WIDGETS, STANDARD_WIDGETS } from "@/lib/portal-pages";
import { deletePortalPage, savePortalPage } from "../actions";

const POSITIONS = [{ value: "", label: "Not shown" }, ...PORTAL_WIDGET_KEYS.map((_, i) => ({ value: String(i + 1), label: `Position ${i + 1}` }))];

/** Phase 344: one portal home page, new or existing. */
export default async function PortalPageEdit({ params }: PageProps<"/admin/portal-pages/[id]">) {
  await requireAdmin("admin.portal");
  const { id } = await params;
  const isNew = id === "new";
  const [page, groups, count] = await Promise.all([
    isNew ? null : db.portalPage.findUnique({ where: { id } }),
    db.userGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.portalPage.count(),
  ]);
  if (!isNew && !page) notFound();
  // A new page starts as the standard home, so the admin changes only what differs.
  const widgets = page ? cleanWidgets(page.widgets) : STANDARD_WIDGETS;
  const chosen = new Set(page?.userGroupIds ?? []);

  return (
    <div>
      <PageHeader
        back={{ href: "/admin/portal-pages", label: "Portal home pages" }}
        title={isNew ? "New home page" : page!.name}
        actions={!isNew ? <ConfirmButton action={deletePortalPage.bind(null, id)} label="Delete" variant="danger" confirm="Delete this page?" /> : null}
      />
      <ActionForm action={savePortalPage.bind(null, isNew ? null : id)} className="grid max-w-3xl gap-4">
        <Field label="Page name" name="name">
          <Input name="name" defaultValue={page?.name} maxLength={100} required />
          <FieldError name="name" />
        </Field>
        <Field label="Description" name="description">
          <Textarea name="description" defaultValue={page?.description ?? undefined} maxLength={500} />
        </Field>
        <fieldset>
          <legend className="text-[0.8125rem] font-semibold text-sd-text">Who gets this page</legend>
          {page?.isDefault ? (
            <p className="mt-1 text-sm text-sd-muted">
              This is the default page: everyone without a group page gets it. To share it with user groups instead, use Not default on the
              list first.
            </p>
          ) : groups.length ? (
            <>
              <p className="mt-1 text-xs text-sd-muted">Requesters in any of these user groups. With none ticked, the page reaches no one unless it is the default.</p>
              <div className="mt-2 grid gap-1 sm:grid-cols-3">
                {groups.map((g) => (
                  <Checkbox key={g.id} name="userGroupIds" value={g.id} defaultChecked={chosen.has(g.id)} label={g.name} />
                ))}
              </div>
            </>
          ) : (
            <p className="mt-1 text-sm text-sd-muted">There are no user groups yet. Make this the default page from the list, or add user groups first.</p>
          )}
        </fieldset>
        <fieldset>
          <legend className="text-[0.8125rem] font-semibold text-sd-text">Widgets</legend>
          <p className="mt-1 text-xs text-sd-muted">
            Give each widget you want a position. A widget whose portal tab is hidden (Portal settings) still does not show: Consumables given
            to me goes with the Assets tab, as My assets does, and Frequently used templates with the Catalog tab. My pending surveys shows
            only while the satisfaction survey is switched on.
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {PORTAL_WIDGET_KEYS.map((k) => {
              const at = widgets.indexOf(k);
              return (
                <Field key={k} label={PORTAL_WIDGETS[k]} name={`pos_${k}`}>
                  <Select name={`pos_${k}`} options={POSITIONS} defaultValue={at < 0 ? "" : String(at + 1)} />
                </Field>
              );
            })}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Widget columns" name="columns" hint="On wide screens; narrow screens stack the widgets.">
            <Select
              name="columns"
              options={PAGE_COLUMNS.map((n) => ({ value: String(n), label: n === 1 ? "One column" : `${["", "", "Two", "Three", "Four"][n]} columns` }))}
              defaultValue={String(page ? cleanColumns(page.columns) : 3)}
            />
            <FieldError name="columns" />
          </Field>
          <Field label="Order" name="sortOrder" hint="When a requester's groups match several pages, the lowest number wins.">
            <Input name="sortOrder" type="number" min={0} max={9999} defaultValue={page?.sortOrder ?? count} />
            <FieldError name="sortOrder" />
          </Field>
        </div>
        <div className="grid gap-2">
          <Checkbox name="showBanner" defaultChecked={page?.showBanner ?? true} label="Show the welcome card with the search" />
          <Checkbox name="showTiles" defaultChecked={page?.showTiles ?? true} label="Show the shortcut cards (Report an issue, Service request, Knowledge base, My devices)" />
          <Checkbox name="isActive" defaultChecked={page?.isActive ?? true} label="Switched on" />
        </div>
      </ActionForm>
    </div>
  );
}
