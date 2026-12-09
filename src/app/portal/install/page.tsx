import { InstallApp } from "@/components/app-install";
import { requireUser } from "@/lib/auth/session";
import { appName } from "@/lib/app-install";
import { instanceSettings } from "@/lib/instance";
import { getSetting } from "@/lib/settings";

/** Phase 346: install the portal as an app on a phone, tablet or computer. */
export default async function InstallPage() {
  await requireUser();
  const [instance, portal] = await Promise.all([instanceSettings(), getSetting("portal")]);
  const name = appName(portal.title, instance.name);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-[1.5rem] font-extrabold text-sd-title">Install the app</h1>
      <p className="mt-2 mb-4 text-sd-muted">Put {name} on your home screen or desktop and open it like any other app, in its own window.</p>
      <InstallApp name={name} />
    </div>
  );
}
