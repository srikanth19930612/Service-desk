import { redirect } from "next/navigation";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { FormScreen } from "@/components/screens";
import { Button, Card, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { ciStateOptions, defaultCiStateId } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { ciFieldDefs } from "@/lib/record-fields";
import { saveCiAction } from "../actions";
import { CiForm } from "../ci-form";

export default async function NewCiPage({ searchParams }: PageProps<"/cmdb/new">) {
  const user = await requireUser();
  if (!can(user, "assets", "create")) redirect("/forbidden");
  const [types, sites, states, defaultState] = await Promise.all([
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.site.findMany({ orderBy: { name: "asc" } }),
    ciStateOptions(),
    defaultCiStateId().catch(() => undefined),
  ]);
  const asked = (await searchParams).type;
  // The CI type is chosen first, so the form can show that type's own fields.
  const type = typeof asked === "string" ? types.find((t) => t.id === asked) : undefined;
  const defs = type ? await ciFieldDefs(type.id) : [];
  return (
    <FormScreen
      title="New CI"
      subtitle="For hardware, add the CI from the asset page instead so the two stay linked."
      back="/cmdb"
    >
      <Card className="mb-5 max-w-3xl p-4">
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-slate-700">Type of CI to add</span>
            <Select name="type" placeholder="— Choose —" defaultValue={type?.id ?? ""} options={types.map((t) => ({ value: t.id, label: t.name }))} />
          </label>
          <Button type="submit" variant="secondary">
            Show its fields
          </Button>
        </form>
        <p className="mt-2 text-xs text-slate-500">Each CI type can have its own fields. Choose the type to see them.</p>
      </Card>
      <CiForm
        key={type?.id ?? "none"}
        action={saveCiAction.bind(null, null)}
        types={types.map((t) => ({ value: t.id, label: t.name }))}
        states={states}
        sites={sites.map((s) => ({ value: s.id, label: s.name }))}
        values={{ ciTypeId: type?.id, stateId: defaultState }}
        owner={null}
        submitLabel="Add CI"
        cancelHref="/cmdb"
        additional={type ? <RecordFieldInputs defs={defs} typeId={type.id} /> : null}
      />
    </FormScreen>
  );
}
