import { Table, Td } from "@/components/ui";
import type { ResourceRow } from "@/lib/projects/resources";
import { formatDuration } from "@/lib/time";

/** People and their open project work: tasks, remaining estimate, overdue tasks, time logged. */
export function ResourceTable({ rows, showProjects }: { rows: ResourceRow[]; showProjects: boolean }) {
  return (
    <Table head={["Person", ...(showProjects ? ["Projects"] : []), "Open tasks", "Still to do (est.)", "Overdue tasks", "Time logged"]} empty="No one has project work here yet.">
      {rows.map((r) => (
        <tr key={r.userId}>
          <Td className="font-medium">{r.name}</Td>
          {showProjects ? <Td className="tabular-nums">{r.projects}</Td> : null}
          <Td className="tabular-nums">{r.openTasks}</Td>
          <Td className="tabular-nums">{r.remainingHours ? `${r.remainingHours} h` : "—"}</Td>
          <Td className={`tabular-nums ${r.overdueTasks ? "font-medium text-red-700" : ""}`}>{r.overdueTasks || "—"}</Td>
          <Td className="tabular-nums">{r.loggedMinutes ? formatDuration(r.loggedMinutes) : "—"}</Td>
        </tr>
      ))}
    </Table>
  );
}
