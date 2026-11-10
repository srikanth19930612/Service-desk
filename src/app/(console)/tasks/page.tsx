import { redirect } from "next/navigation";

/** The task list moved to Activities; old links keep working. */
export default async function TasksRedirect({ searchParams }: PageProps<"/tasks">) {
  const view = (await searchParams).view;
  redirect(typeof view === "string" ? `/activities?view=${encodeURIComponent(view)}` : "/activities");
}
