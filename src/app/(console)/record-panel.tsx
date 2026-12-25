"use client";

// Phase 437: the panel at the side for the record a link on Home or a dashboard names. A request has
// its own panel; a task, activity, reminder or announcement is read from the server with its buttons.
import { useEffect, useState } from "react";
import { SlideHead, SlideOver, SlideSkeleton } from "@/components/slide-over";
import { RECORD_NOUN, recordLink } from "@/lib/panel-links";
import { recordPanelAction, type RecordPanelContent } from "./record-panel-action";
import { RequestPanel } from "./requests/request-panel";

type Props = {
  href: string;
  /** The records of the list it was opened from, in order. */
  hrefs: string[];
  onShow: (href: string) => void;
  onClose: () => void;
  onChanged?: () => void;
  /** Changes when the page was read again: the record is then read again too. */
  stamp?: string;
};

export function RecordPanel(props: Props) {
  const record = recordLink(props.href);
  if (record?.kind !== "request") return <OtherPanel {...props} />;
  const numbers = props.hrefs.flatMap((h) => {
    const r = recordLink(h);
    return r?.kind === "request" ? [r.number] : [];
  });
  return <RequestPanel number={record.number} numbers={numbers} onShow={(n) => props.onShow(`/requests/${n}`)} onClose={props.onClose} onChanged={props.onChanged} />;
}

function OtherPanel({ href, hrefs, onShow, onClose, stamp }: Props) {
  const [got, setGot] = useState<{ href: string; content: RecordPanelContent | null } | null>(null);
  useEffect(() => {
    let on = true;
    void recordPanelAction(href).then((content) => {
      if (on) setGot({ href, content });
    });
    return () => {
      on = false;
    };
  }, [href, stamp]);

  const content = got?.href === href ? got.content : undefined;
  const at = hrefs.indexOf(href);
  const record = recordLink(href);
  const noun = record ? RECORD_NOUN[record.kind] : "record";
  return (
    <SlideOver
      noun={noun}
      at={at}
      of={hrefs.length}
      onPrevious={at > 0 ? () => onShow(hrefs[at - 1]) : undefined}
      onNext={at >= 0 && at < hrefs.length - 1 ? () => onShow(hrefs[at + 1]) : undefined}
      onClose={onClose}
      href={href}
      busy={content === undefined}
    >
      {content === undefined ? (
        <SlideSkeleton noun={noun} />
      ) : content === null ? (
        <p id="peek-title" className="p-10 text-center text-[0.8667rem] text-sd-muted">
          That {noun} is not available.
        </p>
      ) : (
        // Keyed by the record: a form or an answer of the one before must not stay.
        <div key={href} className="flex min-h-0 flex-1 flex-col">
          <SlideHead kicker={content.kicker} title={content.title}>
            <div className="mt-3 flex flex-wrap items-start gap-2 pb-4">{content.tools}</div>
          </SlideHead>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-sd-border p-5 md:p-6">{content.body}</div>
        </div>
      )}
    </SlideOver>
  );
}
