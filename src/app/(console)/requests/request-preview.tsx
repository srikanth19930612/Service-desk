// The preview pane of the split view: the chosen request's essentials and its latest
// conversation, without leaving the list.
import { plainMentions } from "@/lib/requests/mentions";
import Link from "next/link";
import { Badge } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { formatDateTime } from "@/lib/time";

const KIND: Record<string, string> = { REPLY: "Reply", NOTE: "Note", REQUESTER_MESSAGE: "Requester", FORWARD: "Forwarded" };

export async function RequestPreview({ number, user, prefixes }: { number: number | null; user: CurrentUser; prefixes: { incidentPrefix: string; servicePrefix: string } }) {
  const scope = requestWhereFor(user, "view");
  const request =
    number && scope
      ? await db.request.findFirst({
          where: { AND: [scope, { number }] },
          include: {
            status: true,
            priority: true,
            technician: { select: { name: true } },
            group: { select: { name: true } },
            requester: { select: { name: true, email: true } },
            site: { select: { name: true, timeZone: true } },
            comments: { orderBy: { createdAt: "desc" }, take: 5, include: { author: { select: { name: true } } } },
          },
        })
      : null;
  if (!request) {
    return <div className="flex items-center justify-center p-10 text-[0.8667rem] text-sd-muted">{number ? "That request is not available." : "Choose a request on the left to see it here."}</div>;
  }
  const tz = request.site?.timeZone;
  const props: [string, React.ReactNode][] = [
    ["Requester", request.requester.name],
    ["Status", <Badge key="s" color={request.status.color}>{request.status.name}</Badge>],
    ["Priority", request.priority ? <Badge key="p" color={request.priority.color}>{request.priority.name}</Badge> : "—"],
    ["Technician", request.technician?.name ?? "Unassigned"],
    ["Group", request.group?.name ?? "—"],
    ["Due by", request.resolutionDueAt ? formatDateTime(request.resolutionDueAt, tz) : "—"],
    ["Created", formatDateTime(request.createdAt, tz)],
  ];
  return (
    <div className="min-w-0 p-4 md:p-6" data-testid="request-preview">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[0.8667rem] text-slate-500">{formatRef(request, prefixes)}</span>
        <h2 className="text-base font-semibold text-sd-title">{request.subject}</h2>
        <Link href={`/requests/${request.number}`} className="ml-auto text-[0.8667rem] text-indigo-700 hover:underline">
          Open
        </Link>
      </div>
      <dl className="mt-3 grid grid-cols-[7.5rem_1fr] gap-y-1 text-[0.8667rem]">
        {props.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-500">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-4 text-[0.8667rem] font-semibold text-sd-title">Description</h3>
      <p className="mt-1 whitespace-pre-wrap text-[0.8667rem] text-slate-700">{request.description || "No description."}</p>
      <h3 className="mt-4 text-[0.8667rem] font-semibold text-sd-title">Latest conversation</h3>
      {request.comments.length ? (
        <ul className="mt-1 space-y-2">
          {request.comments.map((c) => (
            <li key={c.id} className="rounded border border-sd-border bg-sd-canvas px-3 py-2 text-[0.8667rem]">
              <div className="mb-1 text-[0.8rem] text-slate-500">
                {KIND[c.kind] ?? c.kind} · {c.author?.name ?? c.authorEmail ?? "Unknown"} · {formatDateTime(c.createdAt, tz)}
              </div>
              <p className="line-clamp-4 whitespace-pre-wrap text-slate-700">{plainMentions(c.body)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[0.8667rem] text-sd-muted">Nothing yet.</p>
      )}
    </div>
  );
}
