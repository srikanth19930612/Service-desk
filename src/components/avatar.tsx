import Image from "next/image";
import { initialsOf } from "@/lib/avatar";
import { cx } from "./ui";

/**
 * Phase 360: a person in a round frame, their profile picture when they have one and their
 * initials otherwise. The frame's size and colours come from the caller (`className`); the
 * picture fills it and is cropped to it, never stretched. `src` is `avatarSrc(person)`.
 * Decoration beside a name that is already written out, so it is hidden from screen readers.
 */
export function Avatar({ name, src, className }: { name: string | null | undefined; src: string | null; className?: string }) {
  return (
    <span aria-hidden data-avatar={src ? "picture" : "initials"} className={cx("flex shrink-0 items-center justify-center overflow-hidden rounded-full", className)}>
      {/* Served as uploaded (no resizing here), so the optimizer is left out, as for the logo. */}
      {src ? <Image src={src} alt="" width={96} height={96} unoptimized className="h-full w-full object-cover" /> : initialsOf(name)}
    </span>
  );
}
