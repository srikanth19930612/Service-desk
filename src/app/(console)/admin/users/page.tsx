import { requireAdmin } from "@/lib/auth/session";
import { pageNumber } from "@/lib/record-number";
import { UserList } from "./user-list";

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const user = await requireAdmin("admin.users");
  const sp = await searchParams;
  const type = sp.type === "REQUESTER" ? "REQUESTER" : "TECHNICIAN";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  return <UserList type={type} q={q} page={pageNumber(sp.page)} viewerId={user.id} table={sp} />;
}
