"use client";

import { useEffect, useRef } from "react";

/** Phase 145: opens the Gantt chart scrolled to today's line, as the reference does. */
export function ScrollToToday({ left }: { left: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = ref.current?.closest("[data-gantt-scroll]");
    if (box && left > 0) box.scrollLeft = left;
  }, [left]);
  return <span ref={ref} hidden />;
}
