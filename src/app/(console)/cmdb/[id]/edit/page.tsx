import { notFound } from "next/navigation";
import { FormScreen } from "@/components/screens";
import { requireUser } from "@/lib/auth/session";
import { ciStateOptions, oneCiWhere } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { RecordFieldInputs } from "@/components/record-field-inputs";
import { ciFieldDefs } from "@/lib/record-fields";
import { saveCiAction } from "../../actions";
import { CiForm } from "../../ci-form";
import { OverwriteBox } from "@/components/action-form";
import { seenMark, SEEN_FIELD } from "@/lib/edit-collisions";

export default async function EditCiPage({ params }: PageProps<"/cmdb/[id]/edit">) {
  const user = await requireUser();
  const { id } = await params;
  const where = oneCiWhere(user, "edit", id);
  // Phase 275: what this page has seen, taken before the CI is read (a change in between only asks).
  const seen = await seenMark("Ci", id);
  const ci = where ? await db.ci.findFirst({ where, include: { owner: { select: { id: true, name: true, email: true } }, managedBy: { select: { id: true, name: true, email: true } } } }) : null;
  if (!ci) notFound();
  const [types, sites, defs, states] = await Promise.all([
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.site.findMany({ orderBy: { name: "asc" } }),
    ciFieldDefs(ci.ciTypeId),
    ciStateOptions(ci.stateId),
  ]);
  const back = `/cmdb/${id}`;
  return (
    <FormScreen
      title={`Edit ${ci.name}`}
      back={back}
    >
      <CiForm
        action={saveCiAction.bind(null, id)}
        types={types.map((t) => ({ value: t.id, label: t.name }))}
        states={states}
        sites={sites.map((s) => ({ value: s.id, label: s.name }))}
        values={ci}
        owner={ci.owner}
        managedBy={ci.managedBy}
        submitLabel="Save changes"
        cancelHref={back}
        additional={
          <>
            <RecordFieldInputs defs={defs} values={ci.customFields} typeId={ci.ciTypeId} />
            <input type="hidden" name={SEEN_FIELD} value={seen.toISOString()} />
            <OverwriteBox href={back} />
          </>
        }
      />
    </FormScreen>
  );
}
