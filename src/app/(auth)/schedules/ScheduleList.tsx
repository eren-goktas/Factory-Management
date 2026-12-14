"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import StatusBadge from "@/components/StatusBadge";

type S = { id: string; weekStart: string; status: string; creator: { name: string }; _count: { assignments: number } };

export default function ScheduleList() {
  const { data } = useSession();
  const role = data?.user?.role;
  const [items, setItems] = useState<S[]>([]);
  const [week, setWeek] = useState("");
  const [copy, setCopy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => fetch("/api/schedules").then((r) => r.json()).then((d) => Array.isArray(d) && setItems(d));
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/schedules", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ weekStart: week, copyFromActive: copy }) });
    setMsg(r.ok ? "Schedule created." : (await r.json()).error); load();
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">All Schedules</h2>
      {role === "SUPERVISOR" && <p className="text-sm text-slate-600">Only the published (active) schedule is shown. You can update job progress from the schedule screen.</p>}
      {(role === "PLANNER" || role === "ADMIN") && (
        <form onSubmit={create} className="flex items-end gap-2">
          <label className="text-sm">Week start<input type="date" required value={week} onChange={(e) => setWeek(e.target.value)} className="ml-2 rounded border px-2 py-1" /></label>
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />Create revision from active schedule</label>
          <button className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">New Schedule</button>
          {msg && <span className="text-sm text-slate-600">{msg}</span>}
        </form>
      )}
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr><th className="p-2">Week</th><th className="p-2">Status</th><th className="p-2">Created by</th><th className="p-2">Assignments</th><th className="p-2">Actions</th></tr></thead>
        <tbody>
          {items.map((s) => (
            <tr key={s.id} className="border-t">
              <td className="p-2">{new Date(s.weekStart).toLocaleDateString("en-GB")}</td>
              <td className="p-2"><StatusBadge status={s.status} /></td>
              <td className="p-2">{s.creator?.name}</td>
              <td className="p-2">{s._count.assignments}</td>
              <td className="space-x-3 p-2">
                <Link className="text-blue-600 underline" href={`/schedules/${s.id}`}>View</Link>
                {s.status === "PENDING" && (role === "MANAGER" || role === "ADMIN") && <Link className="text-amber-700 underline" href={`/schedules/${s.id}/approve`}>Approval Screen</Link>}
              </td>
            </tr>
          ))}
          {!items.length && <tr><td colSpan={5} className="p-4 text-center text-slate-500">No schedules found.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
