// Phase 510: the Setup groups one person sees. Beside the right a group asks for, a page can be
// for administrators of the whole desk only (`wholeDesk`): a Site Administrator holds every Setup
// right too, for their own sites.
import { scopeFor, type Grant } from "@/lib/permissions";
import { ADMIN_SECTIONS, type SetupGroup } from "./nav";

export function setupGroupsFor(grants: Grant[]): SetupGroup[] {
  return ADMIN_SECTIONS.flatMap((s) => {
    const scope = scopeFor(grants, s.module, "manage");
    if (!scope) return [];
    // Only what the pages show goes on to the browser: no permission names, no marks.
    return [{ title: s.title, links: s.links.filter((l) => !l.wholeDesk || scope === "ALL").map(({ href, label, short }) => (short ? { href, label, short } : { href, label })) }];
  });
}
