// Phase 203: a release's stage and Planning file boxes (the list itself, shared with changes since
// Phase 204, is in src/lib/stage-file-boxes.ts), and which files Copy release takes. Pure.
import { boxName, FILE_BOXES, stageBoxes, stageFileBox, type FileBox } from "@/lib/stage-file-boxes";

export { boxName, type FileBox };

export const RELEASE_FILE_BOXES: FileBox[] = FILE_BOXES.release;

/** The release box a slot names, or null for an unknown one. */
export const fileBox = (slot: unknown): FileBox | null => stageFileBox("release", slot);

/** A release stage's boxes in the reference's order (none for Submission). */
export const boxesOf = (stage: string) => stageBoxes("release", stage);

/** The release stages that have boxes. */
export const FILE_STAGES = [...new Set(RELEASE_FILE_BOXES.map((b) => b.stage))];

/** Which files a copy takes: the release's own (Attachments ticked) and the boxes of the stages whose Attachments are ticked. */
export function copyFileSelection(parts: Set<string>): { own: boolean; slots: string[] } {
  return { own: parts.has("attachments"), slots: RELEASE_FILE_BOXES.filter((b) => parts.has(`files:${b.stage}`)).map((b) => b.slot) };
}
