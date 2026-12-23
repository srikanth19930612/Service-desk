import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { instanceSettings } from "@/lib/instance";
import { noticeDue, noticeShown, paragraphs } from "@/lib/privacy/notice";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { AckForm } from "./ack-form";

/**
 * Phase 418: the privacy notice. Anyone may read it, signed in or not; someone who still has to
 * acknowledge the current version gets the tick box under it.
 */
export default async function PrivacyNoticePage() {
  const [notice, instance, user] = await Promise.all([getSetting("privacyNotice"), instanceSettings(), getCurrentUser()]);
  const shown = noticeShown(notice);
  const person = user && shown ? await db.user.findUnique({ where: { id: user.id }, select: { privacyAckVersion: true, privacyAckAt: true } }) : null;
  const due = Boolean(user && noticeDue(notice, { userType: user.userType, privacyAckVersion: person?.privacyAckVersion ?? null }));
  const home = user ? (user.userType === "TECHNICIAN" ? "/" : "/portal") : "/login";

  return (
    <main className="flex min-h-screen justify-center bg-sd-canvas px-4 py-10">
      <div className="h-fit w-full max-w-2xl rounded-xl bg-white p-8 shadow-pop">
        <p className="text-[0.8125rem] font-medium text-sd-muted">{instance.name}</p>
        <h1 className="mt-1 text-[1.5rem] font-extrabold tracking-[-0.025em] text-sd-title">{shown ? notice.title : "Privacy notice"}</h1>
        {shown ? (
          <>
            {notice.publishedAt ? <p className="mt-1 text-xs text-sd-muted">Version {notice.version}, published {formatDateTime(new Date(notice.publishedAt))}</p> : null}
            <div className="mt-5 space-y-3 text-[0.9375rem] leading-6 text-slate-800" data-testid="privacy-notice-text">
              {paragraphs(notice.text).map((p, i) => (
                <p key={i} className="whitespace-pre-line">
                  {p}
                </p>
              ))}
            </div>
            {due ? (
              <AckForm />
            ) : (
              <p className="mt-6 border-t border-slate-200 pt-5 text-sm text-slate-600">
                {person?.privacyAckAt && (person.privacyAckVersion ?? 0) >= notice.version ? `You acknowledged this notice on ${formatDateTime(person.privacyAckAt)}. ` : null}
                <Link href={home} className="font-medium text-indigo-700 hover:underline">
                  {user ? "Back to the desk" : "Back to sign-in"}
                </Link>
              </p>
            )}
          </>
        ) : (
          <p className="mt-4 text-sm text-slate-600">
            No privacy notice is published here.{" "}
            <Link href={home} className="font-medium text-indigo-700 hover:underline">
              {user ? "Back to the desk" : "Back to sign-in"}
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}