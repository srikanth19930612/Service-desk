// The Comments tab of a project and of a milestone. Callers check that the person sees the
// project (and the milestone).
import { CommentThread } from "@/components/comment-thread";
import { addProjectCommentAction, deleteProjectCommentAction, editProjectCommentAction } from "@/app/(console)/projects/milestone-actions";
import { moderatesProjectComments, projectCommentsFor } from "@/lib/projects/comments";
import type { ProjectAccess } from "@/lib/projects/service";

export async function ProjectComments({ projectId, milestoneId, readerId, access }: { projectId: string; milestoneId: string | null; readerId: string; access: ProjectAccess }) {
  const rows = await projectCommentsFor(projectId, milestoneId);
  // Project comments are for the people working on it: nothing is shown to requesters.
  const comments = rows.map((c) => ({ ...c, showToRequester: false, replies: c.replies.map((r) => ({ ...r, showToRequester: false })) }));
  return (
    <CommentThread
      headingId={milestoneId ? "milestone-comments" : "project-comments"}
      comments={comments}
      readerId={readerId}
      tech={false}
      canModerate={moderatesProjectComments(access)}
      emptyText="No comments yet."
      actions={{
        add: (parentId) => addProjectCommentAction.bind(null, projectId, milestoneId, parentId),
        edit: (commentId) => editProjectCommentAction.bind(null, projectId, commentId),
        remove: (commentId) => deleteProjectCommentAction.bind(null, projectId, commentId),
        // Never offered: there is no requester lock on project comments.
        shown: () => async () => ({}),
      }}
    />
  );
}
