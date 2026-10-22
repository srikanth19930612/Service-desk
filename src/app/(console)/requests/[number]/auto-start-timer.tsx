"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Starts the owner's worklog timer once the request page is open in the browser (Request
 * settings). A client effect, not the page render, so a link prefetch never starts one; the
 * action only starts, so running twice does nothing.
 */
export function AutoStartTimer({ start }: { start: () => Promise<boolean> }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    start().then((started) => {
      if (started) router.refresh();
    });
  }, [start, router]);
  return null;
}
