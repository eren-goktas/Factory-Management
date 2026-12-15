import Link from "next/link";
import { auth } from "@/auth";
import PersonName from "@/components/PersonName";
import { getMachineBoard } from "@/lib/daily-plan";
import { formatTime } from "@/lib/date-format";

type Job = NonNullable<Awaited<ReturnType<typeof getMachineBoard>>[number]["current"]>;

function Pieces({ job }: { job: Job }) {
  const w = job.workOrder;
  if (w.quantity == null) return <span className="text-slate-400">No piece count</span>;
  const done = Math.min(w.quantity, Math.max(0, w.producedQty - w.scrapQty));
  const pct = w.quantity ? Math.round((done / w.quantity) * 100) : 0;
  return (
    <div className="min-w-40">
      <div className="text-xs">{done < w.quantity ? <>Piece <b>{done + 1}</b> of {w.quantity}</> : <b>All {w.quantity} done</b>} · {done} done ({pct}%)</div>
      <div className="mt-1 h-2 rounded bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded bg-green-600" style={{ width: `${pct}%` }} />
      </div>
      {w.scrapQty > 0 && <div className="text-xs text-red-700">{w.scrapQty} scrap</div>}
    </div>
  );
}

/** Every machine at a glance: status, part and piece count of the running job, and who is at the machine. */
export default async function MachineBoard() {
  const now = new Date();
  const [rows, session] = await Promise.all([getMachineBoard(now), auth()]);
  const meId = session?.user?.id;
  return (
    <section>
      <h2 className="mb-2 font-semibold">Machines Now <span className="text-xs font-normal text-slate-500">(approved plan, {formatTime(now)})</span></h2>
      <div className="overflow-x-auto">
        <table className="w-full rounded border bg-white text-sm">
          <thead className="bg-slate-100 text-left"><tr><th className="p-2">Machine</th><th className="p-2">Status</th><th className="p-2">Part / Work order</th><th className="p-2">Pieces</th><th className="p-2">At the machine</th></tr></thead>
          <tbody>
            {rows.map((m) => {
              const job = m.current ?? m.next;
              const inSetup = m.current && m.current.setupMinutes > 0 && +now < +m.current.startTime + m.current.setupMinutes * 60_000;
              const status = !m.isActive ? ["Out of service", "bg-red-100 text-red-800"]
                : m.maintenance ? [m.maintenance.type === "BREAKDOWN" ? "Breakdown" : "Maintenance", "bg-amber-100 text-amber-800"]
                : inSetup ? ["Setup", "bg-violet-100 text-violet-800"]
                : m.current ? ["Running", "bg-green-100 text-green-800"]
                : ["Idle", "bg-slate-100 text-slate-600"];
              return (
                <tr key={m.id} className="border-t align-top">
                  <td className="p-2 font-medium">{m.name}</td>
                  <td className="p-2">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${status[1]}`}>{status[0]}</span>
                    <div className="mt-1 text-xs text-slate-500">
                      {m.maintenance ? `until ${formatTime(m.maintenance.endTime)}` : m.current ? `until ${formatTime(m.current.endTime)}` : m.next ? `next at ${formatTime(m.next.startTime)}` : "nothing more today"}
                    </div>
                  </td>
                  <td className="p-2">
                    {job ? <>
                      <div>{job.workOrder.part?.name ?? "—"}</div>
                      <Link className="text-xs text-blue-700 hover:underline" href={`/work-orders/${job.workOrder.id}`}>{job.workOrder.code}</Link>
                    </> : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="p-2">{job ? <Pieces job={job} /> : <span className="text-slate-400">—</span>}</td>
                  <td className="p-2 text-xs">
                    {job?.operators.length ? job.operators.map((o) => <div key={o.user.id}><PersonName name={o.user.name} me={o.user.id === meId} /></div>) : <span className="text-slate-400">—</span>}
                    {job?.setupBy && <div className="text-violet-700">Setter: <PersonName name={job.setupBy.name} me={job.setupBy.id === meId} /></div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
