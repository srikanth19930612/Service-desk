// The preview pane of the split view: the chosen request's essentials and its latest
// conversation, without leaving the list. Phase 436: also the body of the panel that slides over the
// list (`bare`: the panel has its own title and links).
import { plainMentions } from "@/lib/requests/mentions";
import Link from "next/link";
import { PersonAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatRef } from "@/lib/requests/ref";
import { isOverdueNow } from "@/lib/requests/queries";
import { requestWhereFor } from "@/lib/requests/scope";
import { formatDateTime } from "@/lib/time";

const KIND: Record<string, string> = { REPLY: "Reply", NOTE: "Note", REQUESTER_MESSAGE: "Requester", FORWARD: "Forwarded" };

export async function RequestPreview({ number, user, prefixes, bare = false }: { number: number | null; user: CurrentUser; prefixes: { incidentPrefix: string; servicePrefix: string }; bare?: boolean }) {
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
            category: { select: { name: true } },
            comments: { orderBy: { createdAt: "desc" }, take: 5, include: { author: { select: { name: true } } } },
          },
        })
      : null;
  if (!request) {
    return <div className="flex items-center justify-center p-10 text-[0.8667rem] text-sd-muted">{number ? "That request is not available." : "Choose a request on the left to see it here."}</div>;
  }
  const tz = request.site?.timeZone;
  const late = isOverdueNow(request);
  const person = (name: string) => (
    <span className="inline-flex min-w-0 items-center gap-2">
      <PersonAvatar name={name} />
      <span className="min-w-0 break-words">{name}</span>
    </span>
  );
  const props: [string, React.ReactNode][] = [
    ["Requester", person(request.requester.name)],
    ["Technician", request.technician ? person(request.technician.name) : "Unassigned"],
    ["Status", <Badge key="s" color={request.status.color}>{request.status.name}</Badge>],
    ["Priority", request.priority ? <Badge key="p" color={request.priority.color} shape="square">{request.priority.name}</Badge> : "—"],
    ["Group", request.group?.name ?? "—"],
    ["Site", request.site?.name ?? "—"],
    ["Category", request.category?.name ?? "—"],
    [
      "Due by",
      request.resolutionDueAt ? (
        <span key="d" className={late ? "font-semibold text-red-700" : undefined}>
          {formatDateTime(request.resolutionDueAt, tz)}
          {late ? " · overdue" : ""}
        </span>
      ) : (
        "—"
      ),
    ],
    ["Created", formatDateTime(request.createdAt, tz)],
  ];
  const heading = "text-[0.8667rem] font-semibold text-sd-title";
  return (
    <div className="min-w-0 p-5 md:p-6" data-testid="request-preview">
      {bare ? null : (
        <div className="mb-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="font-mono text-[0.75rem] text-sd-ref">{formatRef(request, prefixes)}</span>
          <h2 className="text-base font-semibold text-sd-title">{request.subject}</h2>
          <Link href={`/requests/${request.number}`} className="ml-auto text-[0.8667rem] text-indigo-700 hover:underline">
            Open
          </Link>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5 text-[0.8667rem] text-sd-text sm:grid-cols-3">
        {props.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="mb-1 text-[0.75rem] text-sd-muted">{label}</dt>
            <dd className="min-w-0">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className={`mt-6 ${heading}`}>Description</h3>
      <p className="mt-1.5 whitespace-pre-wrap break-words text-[0.8667rem] leading-relaxed text-sd-text">{request.description || "No description."}</p>
      <h3 className={`mt-6 ${heading}`}>Latest conversation</h3>
      {request.comments.length ? (
        <ul className="mt-3 space-y-4">
          {request.comments.map((c) => {
            const who = c.author?.name ?? c.authorEmail ?? "Unknown";
            return (
              <li key={c.id} className="flex gap-3 text-[0.8667rem]">
                <PersonAvatar name={who} className="mt-0.5 h-7 w-7" />
                <div className="min-w-0 flex-1 rounded-lg bg-sd-canvas px-3.5 py-2.5">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-[0.75rem] text-sd-muted">
                    <span className="text-[0.8125rem] font-semibold text-sd-title">{who}</span>
                    {KIND[c.kind] ?? c.kind} · {formatDateTime(c.createdAt, tz)}
                  </p>
                  <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-sd-text">{plainMentions(c.body)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1.5 text-[0.8667rem] text-sd-muted">Nothing yet.</p>
      )}
    </div>
  );
}
