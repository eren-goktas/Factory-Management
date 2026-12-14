import Link from "next/link";
import { findWorkOfInactiveStaff } from "@/lib/schedule-service";
import { APP_TZ } from "@/lib/date-format";

const when = (d: Date) => d.toLocaleString("en-GB", { timeZone: APP_TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** yyyy-mm-dd in factory time, used to open the schedule on that day. */
const dayParam = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: APP_TZ });

/**
 * Red warning shown to planners, managers and admins on every page while a deactivated employee
 * still has unfinished jobs in a schedule or open maintenance tasks.
 */
export default async function InactiveStaffAlert({ canEdit }: { canEdit: boolean }) {
  const list = await findWorkOfInactiveStaff();
  if (!list.length) return null;
  const jobCount = list.reduce((n, p) => n + p.jobs.length + p.tasks.length, 0);
  return (
    <div role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <p className="font-semibold">
        ⚠ {list.length === 1 ? `${list[0].person} is no longer employed but still has` : `${list.length} people are no longer employed but still have`} {jobCount === 1 ? "1 job" : `${jobCount} jobs`} planned.
        {canEdit ? " Move these jobs or give them to someone else:" : " The planner needs to move these jobs:"}
      </p>
      <ul className="mt-2 space-y-2">
        {list.map((p) => (
          <li key={p.person}>
            <b>{p.person}</b>
            <ul className="ml-5 list-disc">
              {p.jobs.slice(0, 6).map((j, i) => (
                <li key={i}>
                  {j.workOrderCode} on {j.machine}, {when(j.start)} ({j.role}) —{" "}
                  <Link className="font-medium underline" href={`/schedules/${j.scheduleId}?day=${dayParam(j.start)}`}>
                    {j.scheduleStatus === "APPROVED" ? "open the active schedule" : "open the draft on that day"}
                  </Link>
                  {j.scheduleStatus === "APPROVED" && " (approved plans cannot be edited: create a revision under Schedules → New Schedule → “Create revision from active schedule”)"}
                </li>
              ))}
              {p.jobs.length > 6 && <li>…and {p.jobs.length - 6} more schedule jobs</li>}
              {p.tasks.map((t) => (
                <li key={t.id}>Maintenance task <Link className="font-medium underline" href={`/work-orders/${t.id}`}>{t.code}</Link> — {t.title}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
