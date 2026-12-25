// Phase 436: the frame of the pages before the desk (sign in, two-factor, forgotten and new
// password): the form on a plain surface, beside a panel in the accent colour on wide screens. The
// drawing in the panel is made of plain boxes and shows no data.
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

const glass = "absolute rounded-2xl border border-white/20 bg-white/10 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.35)] backdrop-blur-sm";
const bar = (w: string, strong = false) => <span className={cx("block h-2 rounded-full", strong ? "bg-white/75" : "bg-white/30")} style={{ width: w }} />;

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-screen bg-white lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-sd-hero-from to-sd-hero-to text-white lg:block">
        <div aria-hidden className="absolute inset-0">
          <span className="absolute -left-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-white/10" />
          <span className="absolute -bottom-48 -right-24 h-[34rem] w-[34rem] rounded-full border border-white/15" />
          <span className="absolute -bottom-28 -right-4 h-[24rem] w-[24rem] rounded-full border border-white/15" />
          {/* A list with its rows. */}
          <div className={cx(glass, "left-[14%] top-[16%] w-[58%] space-y-4 p-6")}>
            {bar("38%", true)}
            {["72%", "58%", "66%", "49%"].map((w, i) => (
              <div key={w} className="flex items-center gap-3">
                <span className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", i < 2 ? "bg-white/85 text-indigo-700" : "border-2 border-white/40")}>{i < 2 ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}</span>
                <span className="flex-1 space-y-1.5">
                  {bar(w)}
                  {bar(`${40 - i * 5}%`)}
                </span>
                <span className="h-5 w-14 rounded-full bg-white/20" />
              </div>
            ))}
          </div>
          {/* A chart over its corner. */}
          <div className={cx(glass, "right-[9%] top-[45%] flex h-36 w-52 items-end gap-2.5 p-5")}>
            {[38, 62, 48, 80, 56, 94, 72].map((h) => (
              <span key={h} className="flex-1 rounded-t bg-white/60" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <p className="absolute inset-x-[14%] bottom-[11%] max-w-lg text-[2.125rem] font-semibold leading-[1.15] tracking-[-0.03em]">Every request, asset and change in one place.</p>
      </div>
      <div className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[23rem]">{children}</div>
      </div>
    </main>
  );
}
