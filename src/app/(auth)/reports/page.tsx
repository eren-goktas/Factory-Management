import Link from "next/link";
import { prisma } from "@/lib/database";
import { WORK_ORDER_STATUS_LABELS, WORK_ORDER_STATUSES } from "@/lib/roles-and-statuses";
import { DELAY_REASON_LABELS, delayedWorkOrders, machineReliability, machineUtilization } from "@/lib/reports";
import ExportButtons from "@/components/ExportButtons";
import { getActiveSchedule, maintenanceFor } from "@/lib/schedule-service";
import { formatDate, formatDateTime as fmt, formatHours, HOUR_MS } from "@/lib/date-format";

export const dynamic = "force-dynamic";
const DAY = 24 * HOUR_MS;

/** FR-09: makine kullanımı, üretim ilerlemesi ve geciken işler. Veri aktif onaylı çizelgeden alınır (BR-06). */
export default async function ReportsPage() {
  const active = await getActiveSchedule();
  const from = active?.weekStart ?? new Date();
  const to = new Date(+from + 7 * DAY);
  const relFrom = new Date(Date.now() - 30 * DAY), relTo = new Date();
  const [machines, maintenance, shifts, workOrders, breakdowns] = await Promise.all([
    prisma.machine.findMany({ orderBy: { name: "asc" } }),
    prisma.maintenancePeriod.findMany({ where: { endTime: { gt: from }, startTime: { lt: to }, ...(active ? maintenanceFor(active.id) : { scheduleId: null }) } }),
    prisma.shift.findMany({ where: { endTime: { gt: from }, startTime: { lt: to } } }),
    prisma.workOrder.findMany({ where: { type: "PRODUCTION" }, include: { machine: { select: { name: true } } } }),
    // Gerçek arızalar: planlayıcının çizelgeye özel tahmini arızaları (scheduleId dolu) sayılmaz
    prisma.maintenancePeriod.findMany({ where: { type: "BREAKDOWN", scheduleId: null, endTime: { gt: relFrom }, startTime: { lt: relTo } } }),
  ]);
  const reliability = machineReliability(machines, breakdowns, relFrom, relTo);

  const util = machineUtilization(machines, active?.assignments ?? [], maintenance, shifts, from, to);
  const plannedEnd = new Map<string, Date>();
  for (const a of active?.assignments ?? []) if (!plannedEnd.has(a.workOrderId) || a.endTime > plannedEnd.get(a.workOrderId)!) plannedEnd.set(a.workOrderId, a.endTime);
  // OEE = kullanılabilirlik (planlı / kullanılabilir saat) × performans (makine verimi) × kalite (sağlam / üretilen)
  const oee = util.map((u) => {
    const m = machines.find((x) => x.id === u.machineId)!;
    const wos = workOrders.filter((w) => w.machineId === m.id && w.producedQty > 0);
    const produced = wos.reduce((s, w) => s + w.producedQty, 0), scrap = wos.reduce((s, w) => s + w.scrapQty, 0);
    const availability = Math.min(1, u.percent / 100), quality = produced ? (produced - scrap) / produced : 1;
    return { name: m.name, availability, performance: m.efficiency, target: m.targetEfficiency, quality, produced, scrap, oee: availability * m.efficiency * quality };
  });
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const delayed = delayedWorkOrders(workOrders, plannedEnd);
  const counts = new Map<string, number>();
  for (const w of workOrders) counts.set(w.status, (counts.get(w.status) ?? 0) + 1);
  const byStatus = WORK_ORDER_STATUSES.map((s) => ({ status: s, count: counts.get(s) ?? 0 }));
  const total = workOrders.length || 1;
  const completed = byStatus.find((x) => x.status === "COMPLETED")!.count;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">Reports</h1><ExportButtons csvHref="/api/export/reports" /></div>
      <p className="text-sm text-slate-600">
        {active
          ? <>Active schedule: <Link className="text-blue-700 underline" href={`/schedules/${active.id}`}>week of {formatDate(from)}</Link> · {fmt(from)} – {fmt(to)}</>
          : "No approved active schedule yet; utilization cannot be calculated."}
      </p>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-2 font-semibold">Production progress</h2>
        <div className="mb-2 h-3 w-full overflow-hidden rounded bg-slate-100" role="img" aria-label={`Completed: ${Math.round((completed / total) * 100)} percent`}>
          <div className="h-full bg-green-600" style={{ width: `${(completed / total) * 100}%` }} />
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-5">
          {byStatus.map((s) => (
            <div key={s.status} className="rounded border p-2">
              <div className="text-slate-500">{WORK_ORDER_STATUS_LABELS[s.status]}</div>
              <div className="text-2xl font-bold">{s.count}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-2 font-semibold">Machine utilization (active schedule week)</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500"><tr><th className="p-1">Machine</th><th className="p-1">Planned h</th><th className="p-1">Available h</th><th className="p-1 w-1/2">Utilization</th></tr></thead>
          <tbody>
            {util.map((u) => (
              <tr key={u.machineId} className="border-t">
                <td className="p-1 font-medium">{u.name}</td>
                <td className="p-1">{formatHours(u.plannedHours)}</td>
                <td className="p-1">{formatHours(u.availableHours)}</td>
                <td className="p-1">
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 overflow-hidden rounded bg-slate-100"><div className={`h-full ${u.percent > 100 ? "bg-red-600" : "bg-blue-600"}`} style={{ width: `${Math.min(100, u.percent)}%` }} /></div>
                    <span className="w-12 text-right tabular-nums">{u.percent}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-1 font-semibold">OEE (overall equipment effectiveness)</h2>
        <p className="mb-2 text-xs text-slate-500">Below-target performance makes jobs longer; if good parts do not reach the order quantity the job continues and the rest is replanned.</p>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500"><tr><th className="p-1">Machine</th><th className="p-1">Availability</th><th className="p-1">Performance / target</th><th className="p-1">Quality</th><th className="p-1">Produced / scrap</th><th className="p-1">OEE</th></tr></thead>
          <tbody>
            {oee.map((o) => (
              <tr key={o.name} className="border-t">
                <td className="p-1 font-medium">{o.name}</td>
                <td className="p-1">{pct(o.availability)}</td>
                <td className={`p-1 ${o.performance < o.target ? "font-semibold text-red-700" : ""}`}>{pct(o.performance)} / {pct(o.target)}</td>
                <td className="p-1">{pct(o.quality)}</td>
                <td className="p-1 tabular-nums">{o.produced.toLocaleString("en-GB")} / {o.scrap.toLocaleString("en-GB")}</td>
                <td className="p-1 font-semibold tabular-nums">{pct(o.oee)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-2 font-semibold">Delayed jobs ({delayed.length})</h2>
        {!delayed.length ? <p className="text-sm text-slate-500">No delayed jobs.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500"><tr><th className="p-1">Work order</th><th className="p-1">Machine</th><th className="p-1">Due</th><th className="p-1">Planned finish</th><th className="p-1">Reason</th></tr></thead>
            <tbody>
              {delayed.map(({ workOrder: w, reason }) => (
                <tr key={w.id} className="border-t">
                  <td className="p-1"><Link className="text-blue-700 underline" href={`/work-orders/${w.id}`}>{w.code}</Link> — {w.description}</td>
                  <td className="p-1">{w.machine?.name ?? "—"}</td>
                  <td className="p-1">{fmt(w.dueDate)}</td>
                  <td className="p-1">{fmt(plannedEnd.get(w.id))}</td>
                  <td className="p-1">{DELAY_REASON_LABELS[reason]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-1 font-semibold">Breakdown history — last 30 days (MTBF / MTTR)</h2>
        <p className="mb-2 text-xs text-slate-500">MTBF = (operating hours − downtime) ÷ failures; MTTR = downtime ÷ failures. Operating hours = workdays × 11 h shift. A machine without failures has no MTBF.</p>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500"><tr><th className="p-1">Machine</th><th>Failures</th><th>Downtime</th><th>MTBF</th><th>MTTR</th></tr></thead>
          <tbody>
            {reliability.map((x) => (
              <tr key={x.machineId} className={`border-t ${x.failures >= 2 ? "bg-red-50" : ""}`}>
                <td className="p-1">{x.name}</td><td>{x.failures}</td><td>{formatHours(x.downtimeHours)}</td>
                <td>{formatHours(x.mtbfHours)}</td><td>{formatHours(x.mttrHours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
