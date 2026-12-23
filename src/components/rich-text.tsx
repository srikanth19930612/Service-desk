import { cx } from "@/components/ui";
import { showPictures } from "@/lib/rich-text/pictures";
import { sanitizeRichHtml } from "@/lib/rich-text/sanitize";

/**
 * Phase 169: shows a rich-text field. `html` is the stored column (descriptionHtml, bodyHtml and
 * the like), cleaned when it was saved and cleaned again here, so nothing but the editor's tags
 * and safe links ever reaches the page. Without it the plain text shows with its line breaks, as
 * before. A server component: the sanitizer stays out of the browser bundle.
 * Phase 420: with `pictures`, a picture pasted into the text shows in place, from the address
 * that checks the reader may see its record. Only for fields whose service places pictures
 * (a request's replies, notes and requester messages).
 */
export function RichText({
  html,
  text,
  className,
  decorate,
  pictures,
}: {
  html?: string | null;
  text?: string | null;
  className?: string;
  /** Adds markup of the desk's own (such as marked mentions) to the cleaned HTML; must escape what it inserts. */
  decorate?: (cleanHtml: string) => string;
  pictures?: boolean;
}) {
  const sanitized = !html ? "" : pictures ? showPictures(sanitizeRichHtml(html, { pictures: true })) : sanitizeRichHtml(html);
  const clean = sanitized && decorate ? decorate(sanitized) : sanitized;
  if (clean) return <div className={cx("rich-text", className)} dangerouslySetInnerHTML={{ __html: clean }} />;
  if (!text) return null;
  return <div className={cx("whitespace-pre-wrap", className)}>{text}</div>;
}
