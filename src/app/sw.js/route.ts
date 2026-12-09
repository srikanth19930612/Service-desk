import { appName, serviceWorkerSource } from "@/lib/app-install";
import { instanceSettings } from "@/lib/instance";
import { getSetting } from "@/lib/settings";

/**
 * Phase 346: the service worker at /sw.js (its scope is the whole desk). It caches nothing and only
 * answers a failed page load with the offline page. Public, and never cached, so a new version
 * reaches browsers at their next check.
 */
export async function GET() {
  const [instance, portal] = await Promise.all([instanceSettings(), getSetting("portal")]);
  return new Response(serviceWorkerSource(appName(portal.title, instance.name)), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
