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

/** A hue that stays the same for a name, so a person is told apart at a glance in a list. Pure. */
export const hueOf = (name: string) => [...name].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 360, 7);

/**
 * Phase 436: a person's initials in a small round of their own colour, before their name in lists.
 * Decoration beside a name that is written out. The colours are mixed from the surface and the title
 * colour, so the initials keep their contrast in light and dark.
 */
export function PersonAvatar({ name, className }: { name: string; className?: string }) {
  const own = `oklch(58% 0.15 ${hueOf(name)})`;
  return (
    <span
      aria-hidden
      data-avatar="initials"
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full font-semibold leading-none", "text-[0.75rem] tracking-[-0.04em]", className ?? "h-6 w-6")}
      style={{ backgroundColor: `color-mix(in oklab, ${own} 18%, var(--color-sd-surface))`, color: `color-mix(in oklab, ${own} 40%, var(--color-sd-title))` }}
    >
      {initialsOf(name)}
    </span>
  );
}
