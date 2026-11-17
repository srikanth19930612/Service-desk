// Phase 199: Copy release's first step, as in the reference: "Select the stage-wise fields and related
// items, including their values, to be copied to the new release", every part ticked to start with
// and the release's own fields always. Next opens the New release form filled in from it (step two).
import { notFound } from "next/navigation";
import { FormFooter, FormScreen } from "@/components/screens";
import { Button, ButtonLink, Card, Checkbox } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recordNumber } from "@/lib/record-number";
import { RELEASE_COPY_GROUPS } from "@/lib/releases/copy-parts";
import { releaseWhereFor } from "@/lib/releases/scope";
import { getSetting } from "@/lib/settings";

export default async function CopyReleasePage({ params }: PageProps<"/releases/[number]/copy">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  const scope = releaseWhereFor(user, "view");
  const release = can(user, "releases", "create") && number && scope ? await db.release.findFirst({ where: { AND: [scope, { number, isDeleted: false }] }, select: { number: true, title: true } }) : null;
  if (!release) notFound();
  const ref = `${(await getSetting("itsm")).releasePrefix}${release.number}`;
  const back = `/releases/${release.number}`;
  return (
    <FormScreen title="Copy release" subtitle={`${ref} ${release.title}`} back={back}>
      <Card className="max-w-3xl p-5">
        <form method="get" action="/releases/new" className="space-y-5">
          <input type="hidden" name="copy" value={String(release.number)} />
          <p className="text-sm text-slate-600">
            Select the stage-wise fields and related items, including their values, to be copied to the new release. Its scheduled start and end are left for you to set.
          </p>
          {RELEASE_COPY_GROUPS.map((g) => (
            <fieldset key={g.stage} className="space-y-1.5">
              <legend className="text-[0.8667rem] font-semibold text-sd-title">{g.label}</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-1.5">
                {g.stage === "submission" ? <Checkbox label="Release fields" checked disabled readOnly aria-label="Release fields (always copied)" /> : null}
                {g.items.map((i) => (
                  <Checkbox key={i.key} name="p" value={i.key} label={i.label} defaultChecked={!i.off} aria-label={`${g.label}: ${i.label}`} />
                ))}
              </div>
            </fieldset>
          ))}
          <FormFooter>
            <Button type="submit">Next</Button>
            <ButtonLink href={back} variant="secondary">
              Cancel
            </ButtonLink>
          </FormFooter>
        </form>
      </Card>
    </FormScreen>
  );
}
