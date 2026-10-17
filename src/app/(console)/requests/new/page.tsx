import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { QuestionFields } from "@/components/question-fields";
import { SolutionSuggestions } from "@/components/solution-suggestions";
import { parseQuestions } from "@/lib/requests/catalog";
import { parseDefaults, parseFieldConfig } from "@/lib/requests/form-fields";
import { loadRequestOptions } from "@/lib/requests/options";
import { createRequestAction } from "../form-actions";
import { RequestFields } from "../request-fields";

export default async function NewRequestPage({ searchParams }: PageProps<"/requests/new">) {
  const user = await requireUser();
  if (!can(user, "requests", "create")) redirect("/forbidden");
  const sp = await searchParams;
  const [options, templates] = await Promise.all([
    loadRequestOptions(),
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
  ]);
  const template =
    templates.find((t) => t.id === sp.template) ??
    templates.find((t) => t.isDefault && t.kind === "INCIDENT") ??
    templates[0] ??
    null;
  const defaults = parseDefaults(template?.defaults);
  const kind = template?.kind ?? "INCIDENT";

  return (
    <div className="max-w-4xl">
      <Link href="/requests" className="text-sm text-indigo-700 hover:underline">
        ← Requests
      </Link>
      <PageHeader title={kind === "INCIDENT" ? "New incident" : "New service request"} description={template?.description ?? undefined} />
      <nav className="mb-6 flex flex-wrap gap-2 text-sm" aria-label="Templates">
        {templates.map((t) => (
          <Link
            key={t.id}
            href={`/requests/new?template=${t.id}`}
            className={`rounded-full border px-3 py-1 ${t.id === template?.id ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
          >
            {t.name}
          </Link>
        ))}
      </nav>
      <ActionForm action={createRequestAction.bind(null, template?.id ?? null, kind)} submitLabel="Create request" className="space-y-6">
        <RequestFields
          key={template?.id ?? "none"}
          options={options}
          values={{ ...defaults, statusId: defaults.statusId ?? options.status.find((s) => s.systemKey === "open")?.value }}
          config={parseFieldConfig(template?.fieldConfig)}
          requester={null}
          showAttachments
        />
        <QuestionFields questions={parseQuestions(template?.questions)} />
        {kind === "INCIDENT" ? <SolutionSuggestions inputId="subject" linkBase="/solutions" /> : null}
      </ActionForm>
    </div>
  );
}
