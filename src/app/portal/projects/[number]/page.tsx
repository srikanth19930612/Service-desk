import { notFound, redirect } from "next/navigation";
import { BackButton, DetailRow, DetailSection, MetaField, MetaSep, ModuleIcon, RecordScreen } from "@/components/screens";
import { Badge, Table, Td } from "@/components/ui";
import { TASK_STATUS_LABEL } from "@/lib/activities";
import { requireUser } from "@/lib/auth/session";
import { myProject, seesPortalProjects } from "@/lib/portal-projects";
import { recordNumber } from "@/lib/record-number";
import { formatDate } from "@/lib/time";

// Planned dates are calendar days kept at UTC midnight.
const day = (d: Date | null) => (d ? formatDate(d, "UTC") : "—");
const heading = "mb-2.5 text-[0.875rem] font-semibold text-sd-title";
const hint = "text-[0.8125rem] text-sd-muted";

/**
 * Phase 365: one project the signed-in requester is an active member of, to read. The project
 * itself always shows; its milestones and its tasks only where the person's project role gives
 * view on them, narrowed to their own where the role says so. Nothing of the team's own work shows
 * (comments, notes, costs, hours, files, the other members, links, history) and nothing can be
 * changed here. A project the person is not an active member of, or none, is the same "not found".
 */
export default async function PortalProject({ params }: PageProps<"/portal/projects/[number]">) {
  const user = await requireUser();
  if (!seesPortalProjects(user)) redirect("/projects");
  const number = recordNumber((await params).number);
  const project = number ? await myProject(user, number) : null;
  if (!project) notFound();
  return (
    <RecordScreen
      actions={<BackButton href="/portal/projects" label="my projects" />}
      icon={<ModuleIcon module="project" size="lg" />}
      reference={project.reference}
      title={project.title}
      badges={<Badge color={project.status.color}>{project.status.name}</Badge>}
      meta={
        <>
          <MetaField label="Project manager">{project.manager ?? "—"}</MetaField>
          <MetaSep />
          <MetaField label="Your role">{project.role}</MetaField>
        </>
      }
    >
      <DetailSection title="Description">
        <div className="whitespace-pre-wrap text-[0.875rem] text-sd-text sm:col-span-2">{project.description?.trim() ? project.description : "No description."}</div>
      </DetailSection>
      <DetailSection title="Details">
        <DetailRow label="Project code">{project.code}</DetailRow>
        <DetailRow label="Status">{project.status.name}</DetailRow>
        <DetailRow label="Project manager">{project.manager}</DetailRow>
        <DetailRow label="Progress">{`${project.progress}%`}</DetailRow>
        <DetailRow label="Planned start">{project.startDate ? day(project.startDate) : null}</DetailRow>
        <DetailRow label="Planned end">{project.endDate ? day(project.endDate) : null}</DetailRow>
      </DetailSection>
      <section aria-labelledby="project-milestones" className="border-t border-sd-border pt-5">
        <h3 id="project-milestones" className={heading}>
          Milestones
        </h3>
        {project.milestones ? (
          <Table flush head={["Milestone", "Status", "Planned start", "Planned end"]} empty="No milestones to show.">
            {project.milestones.map((m) => (
              <tr key={m.id}>
                <Td>{m.title}</Td>
                <Td>
                  <Badge color={m.status.color}>{m.status.name}</Badge>
                </Td>
                <Td className="whitespace-nowrap">{day(m.startDate)}</Td>
                <Td className="whitespace-nowrap">{day(m.dueDate)}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className={hint}>Your project role does not show this project&apos;s milestones.</p>
        )}
      </section>
      <section aria-labelledby="project-tasks" className="border-t border-sd-border pt-5">
        <h3 id="project-tasks" className={heading}>
          Tasks
        </h3>
        {project.tasks ? (
          <Table flush head={["Task", "Status", "Owner", "Milestone", "Planned start", "Planned end"]} empty="No tasks to show.">
            {project.tasks.map((t) => (
              <tr key={t.id}>
                <Td>
                  {t.title}
                  {t.mine ? (
                    <span className="ml-2 inline-flex h-5 items-center whitespace-nowrap rounded-full bg-indigo-50 px-2 text-[0.6875rem] font-bold text-indigo-700">Your task</span>
                  ) : null}
                </Td>
                <Td className="whitespace-nowrap">{TASK_STATUS_LABEL[t.status as keyof typeof TASK_STATUS_LABEL] ?? t.status}</Td>
                <Td>{t.owner ?? "—"}</Td>
                <Td>{t.milestone ?? "—"}</Td>
                <Td className="whitespace-nowrap">{day(t.startDate)}</Td>
                <Td className="whitespace-nowrap">{day(t.dueDate)}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className={hint}>Your project role does not show this project&apos;s tasks.</p>
        )}
      </section>
    </RecordScreen>
  );
}
