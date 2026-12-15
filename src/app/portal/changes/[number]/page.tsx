import { notFound } from "next/navigation";
import { BackButton, DetailRow, DetailSection, MetaField, MetaSep, ModuleIcon, RecordScreen } from "@/components/screens";
import { Badge } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { myChange } from "@/lib/portal-changes";
import { recordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { formatDate, formatDateTime } from "@/lib/time";

/**
 * Phase 364: one change the signed-in person raised, to read: what they asked for and where it
 * stands. Nothing of the desk's own work shows (notes, work log, roles, votes, links, files), and
 * nothing can be changed here. Anyone else's change, or none, is the same "not found".
 */
export default async function PortalChange({ params }: PageProps<"/portal/changes/[number]">) {
  const user = await requireUser();
  const number = recordNumber((await params).number);
  const change = number ? await myChange(user.id, number) : null;
  if (!change) notFound();
  const itsm = await getSetting("itsm");
  return (
    <RecordScreen
      actions={<BackButton href="/portal/changes" label="my changes" />}
      icon={<ModuleIcon module="change" size="lg" />}
      reference={`${itsm.changePrefix}${change.number}`}
      title={change.title}
      badges={<Badge color={change.status.color}>{change.status.name}</Badge>}
      meta={
        <>
          <MetaField label="Stage">{CHANGE_STAGE_LABEL[change.stage] ?? change.stage}</MetaField>
          <MetaSep />
          <MetaField label="Raised on">{formatDate(change.createdAt)}</MetaField>
        </>
      }
    >
      <DetailSection title="Description">
        <div className="whitespace-pre-wrap text-[0.875rem] text-sd-text sm:col-span-2">{change.description?.trim() ? change.description : "No description."}</div>
      </DetailSection>
      <DetailSection title="Details">
        <DetailRow label="Change type">{change.changeType?.name}</DetailRow>
        <DetailRow label="Reason for change">{change.reason?.name}</DetailRow>
        <DetailRow label="Status">{change.status.name}</DetailRow>
        <DetailRow label="Stage">{CHANGE_STAGE_LABEL[change.stage] ?? change.stage}</DetailRow>
        <DetailRow label="Planned start">{change.scheduledStart ? formatDateTime(change.scheduledStart) : null}</DetailRow>
        <DetailRow label="Planned end">{change.scheduledEnd ? formatDateTime(change.scheduledEnd) : null}</DetailRow>
      </DetailSection>
    </RecordScreen>
  );
}
