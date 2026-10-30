import Link from "next/link";
import { ConfirmButton } from "@/components/action-form";
import { ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/time";
import { languageName } from "@/lib/survey-translation";
import { listSurveyTranslations } from "@/lib/survey-translation-store";
import { deleteSurveyTranslationAction, setSurveyTranslationActiveAction } from "./actions";

export default async function SurveyTranslationsPage() {
  await requireAdmin("admin.portal");
  const rows = await listSurveyTranslations();
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader
        title="Survey translations"
        description="The survey in other languages. A requester sees it in their browser's language when an enabled translation has it, and can switch languages on the survey. Answers are kept in the default language."
        actions={
          <>
            <ButtonLink href="/admin/survey-preview" variant="secondary">
              Preview
            </ButtonLink>
            <ButtonLink href="/admin/survey-translations/new">New translation</ButtonLink>
          </>
        }
      />
      <Table head={["Language", "Status", "Created by", "Created on", "Updated by", "Updated on", ""]} empty="No translations yet.">
        {rows.map((r) => {
          const name = languageName(r.language);
          return (
            <tr key={r.id}>
              <Td>
                <Link href={`/admin/survey-translations/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                  {name}
                </Link>
              </Td>
              <Td>{r.isActive ? "Enabled" : <span className="text-sd-muted">Disabled</span>}</Td>
              <Td>{r.createdBy?.name ?? "—"}</Td>
              <Td>{formatDateTime(r.createdAt)}</Td>
              <Td>{r.updatedBy?.name ?? "—"}</Td>
              <Td>{formatDateTime(r.updatedAt)}</Td>
              <Td className="whitespace-nowrap">
                <div className="flex gap-2">
                  <ConfirmButton
                    action={setSurveyTranslationActiveAction.bind(null, r.id, !r.isActive)}
                    label={r.isActive ? "Disable" : "Enable"}
                    ariaLabel={`${r.isActive ? "Disable" : "Enable"} ${name}`}
                    variant="ghost"
                  />
                  <ConfirmButton
                    action={deleteSurveyTranslationAction.bind(null, r.id)}
                    label="Delete"
                    ariaLabel={`Delete ${name}`}
                    variant="ghost"
                    confirm={`Delete the ${name} translation?`}
                  />
                </div>
              </Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}
