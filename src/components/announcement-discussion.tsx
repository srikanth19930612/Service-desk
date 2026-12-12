// Below an announcement: Follow / Following, and its comments with replies, as in the
// reference. Comments are plain text. Technicians choose whether requesters see a comment
// (the lock); requesters' own comments stay with the desk until a technician shows them.
import { ConfirmButton } from "@/components/action-form";
import { CommentThread } from "@/components/comment-thread";
import { addAnnouncementCommentAction, commentShownAction, deleteAnnouncementCommentAction, editAnnouncementCommentAction, followAnnouncementAction } from "@/app/announcement-actions";
import { commentsFor } from "@/lib/announcement-discussion";
import { readsAsPortal, type AnnouncementReader, type Audience } from "@/lib/announcements";

/**
 * The Follow / Following button: in the announcement's header, and (Phase 351) on each row of the
 * portal's list and home widget, where `title` names the announcement in the button's accessible name
 * so a row's button can be told from the next one's.
 */
export function FollowButton({ id, where, following, title }: { id: string; where: Audience; following: boolean; title?: string }) {
  const row = title ? "h-7 px-2.5 text-xs" : undefined;
  return following ? (
    <ConfirmButton
      action={followAnnouncementAction.bind(null, id, where, false)}
      label="Following"
      ariaLabel={title ? `Following ${title}: stop following` : "Following: stop following this announcement"}
      confirm="If you unfollow this announcement, you will no longer get updates or notifications about it. Continue?"
      className={row}
    />
  ) : (
    <ConfirmButton action={followAnnouncementAction.bind(null, id, where, true)} label="Follow" ariaLabel={title ? `Follow ${title}` : undefined} className={row} />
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
