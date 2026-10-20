// A solution's comments, in the console (with the reference's All / Private views) and on the
// portal article page.
import Link from "next/link";
import { CommentThread } from "@/components/comment-thread";
import { cx } from "@/components/ui";
import { addSolutionCommentAction, deleteSolutionCommentAction, editSolutionCommentAction, solutionCommentShownAction } from "@/app/(console)/solutions/comment-actions";
import type { CurrentUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings";
import { moderatesSolutionComments, solutionCommentsFor, type CommentView, type CommentWhere } from "@/lib/solutions/comments";

export async function SolutionComments({ solutionId, user, where, view = "all", viewHref }: { solutionId: string; user: CurrentUser; where: CommentWhere; view?: CommentView; viewHref?: (v: CommentView) => string }) {
  const tech = where === "console" && user.userType === "TECHNICIAN";
  const [comments, settings] = await Promise.all([solutionCommentsFor(solutionId, user, where, view), getSetting("solutions")]);
  const canWrite = tech || settings.requesterComments;
  return (
    <CommentThread
      headingId={`${where}-solution-comments`}
      comments={comments}
      readerId={user.id}
      tech={tech}
      canModerate={tech && moderatesSolutionComments(user)}
      canWrite={canWrite}
      emptyText={view === "private" ? "No private comments." : "No comments yet."}
      toolbar={
        tech && viewHref ? (
          <nav aria-label="Comment views" className="flex gap-1 text-[0.8667rem]">
            {(["all", "private"] as const).map((v) => (
              <Link key={v} href={viewHref(v)} aria-current={view === v ? "page" : undefined} className={cx("rounded px-2 py-0.5", view === v ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100")}>
                {v === "all" ? "All comments" : "Private comments"}
              </Link>
            ))}
          </nav>
        ) : null
      }
      actions={{
        add: (parentId) => addSolutionCommentAction.bind(null, solutionId, where, parentId),
        edit: (commentId) => editSolutionCommentAction.bind(null, commentId, where),
        remove: (commentId) => deleteSolutionCommentAction.bind(null, commentId, where),
        shown: (commentId, show) => solutionCommentShownAction.bind(null, commentId, where, show),
      }}
    />
  );
}
