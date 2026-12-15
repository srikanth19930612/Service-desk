// The view scopes of the dashboards' modules, for one person (null: none of that module). Moved
// here from the Home page's widget code in Phase 379, so the check on favourite and pinned
// dashboards can use it too.
import { assetWhereFor } from "@/lib/assets/scope";
import { can, type CurrentUser } from "@/lib/auth/session";
import { changeWhereFor } from "@/lib/changes/scope";
import { ciWhereFor } from "@/lib/cmdb/service";
import { contractWhereFor } from "@/lib/contracts/service";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { purchaseWhereFor } from "@/lib/purchases/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { requestWhereFor } from "@/lib/requests/scope";

export function dashboardScopes(user: CurrentUser) {
  return {
    requests: requestWhereFor(user, "view"),
    problems: problemWhereFor(user, "view"),
    changes: changeWhereFor(user, "view"),
    assets: assetWhereFor(user, "view"),
    projects: projectWhereFor(user, "view"),
    // Phase 373
    releases: releaseWhereFor(user, "view"),
    purchases: purchaseWhereFor(user, "view"),
    contracts: contractWhereFor(user, "view"),
    cmdb: ciWhereFor(user, "view"),
    // Software and licences have no scope of their own: the assets view right shows them all.
    software: can(user, "assets", "view") ? {} : null,
  };
}
