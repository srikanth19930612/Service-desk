// Phase 319: Edit beside one of the person's own notes on a problem, change, release or project
// (the Conversations and Notes tabs), as requests' notes have it since Phase 318. The note's text
// opens below; "Save note" keeps it (src/lib/work/items.ts, editNote).
import { ActionForm, FieldError } from "@/components/action-form";
import { LazyDetails } from "@/components/lazy-details";
import { Field, Textarea } from "@/components/ui";
import { editNoteAction } from "@/app/(console)/work-actions";
import type { Owner } from "@/lib/work/items";

export function WorkNoteEdit({ owner, note }: { owner: Owner; note: { id: string; body: string } }) {
  return (
    <LazyDetails name={`edit-note-${note.id}`} summary="Edit" openSummary="Close" summaryClassName="text-[0.8125rem] text-indigo-700 hover:underline" className="w-full">
      <ActionForm action={editNoteAction.bind(null, owner.kind, owner.id, note.id)} submitLabel="Save note" className="mt-2 space-y-2">
        <Field label="Note" name="body" id={`note-${note.id}-body`}>
          <Textarea id={`note-${note.id}-body`} name="body" rows={3} defaultValue={note.body} />
          <FieldError name="body" />
        </Field>
      </ActionForm>
    </LazyDetails>
  );
}
