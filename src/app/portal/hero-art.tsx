import { cx } from "@/components/ui";

/**
 * The portal home's hero drawing: a desk with a monitor, a small plant and a mug, as plain
 * lines in the current text colour. Our own artwork, decorative only.
 */
export function HeroArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 480 320"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={cx("h-auto w-full max-w-[32rem] text-slate-400", className)}
    >
      {/* Desk: the top, two legs and a rail between them */}
      <rect x="36" y="246" width="408" height="10" rx="2" />
      <path d="M66 256 56 312M414 256l10 56M62 290h356" />
      {/* Monitor: the frame, the screen, a few lines of text, the neck and the foot */}
      <rect x="146" y="84" width="188" height="122" rx="6" />
      <rect x="157" y="95" width="166" height="96" rx="2" />
      <path d="M175 116h70M175 130h112M175 144h88M175 158h56" />
      <path d="M229 206l-3 30M251 206l3 30" />
      <rect x="198" y="236" width="84" height="10" rx="3" />
      {/* Keyboard */}
      <rect x="292" y="238" width="78" height="8" rx="2" />
      {/* Plant: the pot and its leaves */}
      <path d="M78 206h44l-6 40H84z" />
      <path d="M100 206c-2-20-12-34-30-40 4 18 14 32 30 40z" />
      <path d="M100 206c2-24 12-40 30-48-2 22-12 38-30 48z" />
      <path d="M100 206c-4-26-2-46 6-62 6 20 4 42-6 62z" />
      {/* Mug, its handle and a little steam */}
      <rect x="384" y="214" width="32" height="32" rx="3" />
      <path d="M416 222h6a8 8 0 0 1 0 16h-6" />
      <path d="M394 206c-5-6 5-10 0-18M406 206c-5-6 5-10 0-18" />
    </svg>
  );
}
