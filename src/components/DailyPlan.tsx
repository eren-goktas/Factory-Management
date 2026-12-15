import Link from "next/link";
import { auth } from "@/auth";
import PersonName, { NameList } from "@/components/PersonName";
import { approvedPlanDays, getDailyPlan, pickDay } from "@/lib/daily-plan";
import { formatDayLabel, formatTime, toDateInput } from "@/lib/date-format";
import { POSITION_LABELS, type Position } from "@/lib/roles-and-statuses";

const LUNCH: Record<string, string> = { A: "12:45–13:45", B: "13:45–14:45" };

/** Approved plan of one day: which machine runs which part, and who works where. Other days appear once approved. */
export default async function DailyPlan({ day: wanted }: { day?: string }) {
  const meId = (await auth())?.user?.id;
  const days = await approvedPlanDays();
  const today = toDateInput(new Date());
  const day = pickDay(days, wanted, today);
  if (!day) {
    return (
      <section className="rounded-lg border bg-white p-4">
        <h2 className="font-semibold">Daily Plan</h2>
        <p className="text-sm text-slate-500">No approved schedule yet. Days appear here as soon as a schedule is approved.</p>
      </section>
    );
  }
  const plan = await getDailyPlan(day);
  return (
    <section className="space-y-3 rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Daily Plan — {formatDayLabel(`${day}T12:00:00`)} <span className="ml-1 rounded bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Approved</span></h2>
        <nav aria-label="Approved days" className="flex flex-wrap gap-1">
          {days.map((d) => (
            <Link key={d} href={`/schedules?day=${d}`} aria-current={d === day ? "date" : undefined}
              className={`rounded border px-2 py-1 text-xs ${d === day ? "border-blue-600 bg-blue-600 text-white" : d === today ? "border-blue-300 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}>
              {d === today ? "Today" : formatDayLabel(`${d}T12:00:00`)}
            </Link>
          ))}
        </nav>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left"><tr><th className="p-2">Machine</th><th className="p-2">Jobs (time · work order · part · pieces)</th><th className="p-2">At the machine</th></tr></thead>
          <tbody>
            {plan.machines.map((m) => (
              <tr key={m.id} className="border-t align-top">
                <td className="p-2 font-medium">{m.name}{!m.isActive && <div className="text-xs font-normal text-red-700">Out of service</div>}</td>
                <td className="p-2">
                  {!m.jobs.length && !m.maintenance.length && <span className="text-slate-400">Idle</span>}
                  <ul className="space-y-1">
                    {m.jobs.map((j) => (
                      <li key={j.id} className={j.operators.some((o) => o.user.id === meId) || j.setupBy?.id === meId ? "-mx-1 rounded bg-yellow-50 px-1" : undefined}>
                        <span className="font-mono text-xs text-slate-500">{formatTime(j.startTime)}–{formatTime(j.endTime)}</span>{" "}
                        <Link className="text-blue-700 hover:underline" href={`/work-orders/${j.workOrder.id}`}>{j.workOrder.code}</Link>
                        {j.workOrder.part && <> · {j.workOrder.part.name}</>}
                        {j.quantity != null && <> · {j.quantity} pcs</>}
                        {j.setupMinutes > 0 && <span className="text-xs text-violet-700"> (setup {j.setupMinutes} min{j.setupBy && <>, <PersonName name={j.setupBy.name} me={j.setupBy.id === meId} /></>})</span>}
                        {j.operators.length > 0 && <span className="text-xs text-slate-500"> — <NameList people={j.operators.map((o) => o.user)} meId={meId} /></span>}
                      </li>
                    ))}
                    {m.maintenance.map((p) => (
                      <li key={p.id} className="text-amber-800">
                        <span className="font-mono text-xs">{formatTime(p.startTime)}–{formatTime(p.endTime)}</span> {p.type === "BREAKDOWN" ? "Breakdown" : "Maintenance"}: {p.description}
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="p-2 text-xs">
                  {m.crew.length ? m.crew.map((c) => <div key={c.id}><PersonName name={c.name} me={c.id === meId} /> <span className="text-slate-500">· lunch {c.lunchGroup}</span></div>) : <span className="text-slate-400">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <h3 className="mb-1 text-sm font-semibold">Who works where</h3>
          {!plan.people.length ? <p className="text-xs text-slate-500">No crew in the approved plan for this day.</p> : (
            <ul className="columns-1 text-xs sm:columns-2">
              {plan.people.map((p) => (
                <li key={p.id} className="break-inside-avoid py-0.5">
                  <b><PersonName name={p.name} me={p.id === meId} /></b> <span className="text-slate-500">({POSITION_LABELS[p.position as Position] ?? p.position})</span> — {p.machine ?? "setup, all machines"} · lunch {p.lunchGroup} {LUNCH[p.lunchGroup]}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="mb-1 text-sm font-semibold">On leave</h3>
          {!plan.absences.length ? <p className="text-xs text-slate-500">Nobody.</p> : (
            <ul className="text-xs">{plan.absences.map((a) => <li key={a.id}><PersonName name={a.name} me={a.id === meId} /> <span className="text-slate-500">· {a.reason}</span></li>)}</ul>
          )}
        </div>
      </div>
    </section>
  );
}
