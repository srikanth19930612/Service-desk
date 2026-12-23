import { UserList } from "@/app/(console)/admin/users/user-list";
import { requireAdmin } from "@/lib/auth/session";
import { pageNumber } from "@/lib/record-number";

/**
 * The console's Requesters tab: the same list as Setup > Users > Requesters, in the console's own
 * frame, for the same people (those who may manage users).
 */
export default async function RequestersPage({ searchParams }: PageProps<"/requesters">) {
  const user = await requireAdmin("admin.users");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  return <UserList type="REQUESTER" q={q} page={pageNumber(sp.page)} from="requesters" viewerId={user.id} table={sp} />;
}
