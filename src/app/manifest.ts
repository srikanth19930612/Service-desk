import type { MetadataRoute } from "next";
import { ACCENT_HEX, appName, shortName } from "@/lib/app-install";
import { accentOf } from "@/lib/appearance";
import { instanceSettings } from "@/lib/instance";
import { getSetting } from "@/lib/settings";

/**
 * Phase 346: the web app manifest, so the desk installs as an app (named after the portal's title
 * or the instance). It opens at "/", which takes requesters to the portal and technicians to the
 * console. Public: browsers fetch it without the sign-in cookie.
 */
// Built per request: the names and the accent come from Setup.
export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [instance, portal, appearance] = await Promise.all([instanceSettings(), getSetting("portal"), getSetting("appearance")]);
  const name = appName(portal.title, instance.name);
  return {
    id: "/",
    name,
    short_name: shortName(name),
    description: instance.description || "Raise requests, follow them and find answers.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f5fb",
    theme_color: ACCENT_HEX[accentOf(appearance.accent)],
    icons: [
      { src: "/app-icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icon/512?maskable=1", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
