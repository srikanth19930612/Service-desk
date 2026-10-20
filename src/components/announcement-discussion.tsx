// Below an announcement: Follow / Following, and its comments with replies, as in the
// reference. Comments are plain text. Technicians choose whether requesters see a comment
// (the lock); requesters' own comments stay with the desk until a technician shows them.
import { ConfirmButton } from "@/components/action-form";
import { CommentThread } from "@/components/comment-thread";
import { addAnnouncementCommentAction, commentShownAction, deleteAnnouncementCommentAction, editAnnouncementCommentAction, followAnnouncementAction } from "@/app/announcement-actions";
import { commentsFor } from "@/lib/announcement-discussion";
import { readsAsPortal, type AnnouncementReader, type Audience } from "@/lib/announcements";

/** The Follow / Following button for the announcement's header. */
export function FollowButton({ id, where, following }: { id: string; where: Audience; following: boolean }) {
  return following ? (
    <ConfirmButton
      action={followAnnouncementAction.bind(null, id, where, false)}
      label="Following"
      ariaLabel="Following: stop following this announcement"
      confirm="If you unfollow this announcement, you will no longer get updates or notifications about it. Continue?"
    />
  ) : (
    <ConfirmButton action={followAnnouncementAction.bind(null, id, where, true)} label="Follow" />
  );
}

export async function AnnouncementDiscussion({ id, reader, where, canModerate }: { id: string; reader: AnnouncementReader; where: Audience; canModerate: boolean }) {
  const comments = await commentsFor(id, reader, where);
  return (
    <div className="mt-6 border-t border-sd-border pt-4">
      <CommentThread
        headingId="announcement-comments"
        comments={comments}
        readerId={reader.id}
        tech={!readsAsPortal(reader, where)}
        canModerate={canModerate}
        actions={{
          add: (parentId) => addAnnouncementCommentAction.bind(null, id, where, parentId),
          edit: (commentId) => editAnnouncementCommentAction.bind(null, commentId, where),
          remove: (commentId) => deleteAnnouncementCommentAction.bind(null, commentId),
          shown: (commentId, show) => commentShownAction.bind(null, commentId, where, show),
        }}
      />
    </div>
  );
}
