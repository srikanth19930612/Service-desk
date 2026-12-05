"use client";

// Phase 346: registers the service worker (offline page only) and keeps the browser's install
// offer for the "Install the app" page, which may open later than the page the offer came on.
import { useEffect, useState, useSyncExternalStore } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Mounted once in the root layout. */
export function AppInstall() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    }
    const onOffer = (e: Event) => {
      // Kept for the Install button; the browser's own install entry stays available.
      e.preventDefault();
      offer = e as InstallEvent;
      changed();
    };
    const onInstalled = () => {
      offer = null;
      changed();
    };
    window.addEventListener("beforeinstallprompt", onOffer);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onOffer);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}

type Platform = "installed" | "ios" | "android" | "desktop";

function detect(): Platform {
  if (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone) return "installed";
  const ua = navigator.userAgent;
  // iPadOS reports a Mac; a touch screen gives it away.
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "desktop";
}

/** The body of /portal/install: a button when the browser offers to install, else the steps. */
export function InstallApp({ name }: { name: string }) {
  const ready = useSyncExternalStore(subscribe, () => offer !== null, () => false);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [outcome, setOutcome] = useState<"accepted" | "dismissed" | null>(null);
  useEffect(() => {
    // After the first render: the server cannot know the device.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(detect());
  }, []);

  const install = async () => {
    const e = offer;
    if (!e) return;
    await e.prompt();
    const choice = await e.userChoice;
    offer = null;
    changed();
    setOutcome(choice.outcome);
  };

  if (platform === "installed" || outcome === "accepted") {
    return (
      <p role="status" data-install="installed" className="rounded-xl bg-white p-5 text-sd-title shadow-card">
        {platform === "installed" ? `You are using ${name} as an app.` : `${name} is installed. Open it from your home screen or app list.`}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {ready ? (
        <div className="rounded-xl bg-white p-5 shadow-card">
          <p className="text-sd-title">Your browser can install {name} now.</p>
          <button type="button" onClick={install} className="mt-3 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            Install the app
          </button>
          {outcome === "dismissed" ? <p className="mt-2 text-sm text-sd-muted">Not installed. You can install it later from here.</p> : null}
        </div>
      ) : null}
      <section aria-label="How to install" data-install={platform ?? "unknown"} className="rounded-xl bg-white p-5 shadow-card">
        <h2 className="text-[1rem] font-bold text-sd-title">{ready ? "Or install it yourself" : "How to install"}</h2>
        {platform === "ios" ? (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[0.875rem]">
            <li>Open this page in Safari.</li>
            <li>Tap the Share button.</li>
            <li>Tap Add to Home Screen, then Add.</li>
          </ol>
        ) : platform === "android" ? (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[0.875rem]">
            <li>Open this page in Chrome or Edge.</li>
            <li>Open the browser menu (⋮).</li>
            <li>Tap Install app (or Add to Home screen).</li>
          </ol>
        ) : (
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[0.875rem]">
            <li>Open this page in Chrome or Edge.</li>
            <li>Click the install icon at the right of the address bar, or open the browser menu and choose Install {name} (in Edge: Apps › Install this site as an app).</li>
            <li>The app opens in its own window and gets an icon in your Start menu or Dock.</li>
          </ol>
        )}
        <p className="mt-3 text-xs text-sd-muted">The app shows the same portal: you still sign in, and it needs a connection.</p>
      </section>
    </div>
  );
}
