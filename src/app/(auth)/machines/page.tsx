"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { MAINTENANCE_ROLES, type Role } from "@/lib/roles-and-statuses";
import { formatDateTime as fmt, fromLocalInput } from "@/lib/date-format";
import { creditLine, IMAGE_CREDITS, machinePhoto } from "@/lib/images";
import AddMachineForm from "@/components/AddMachineForm";

type Period = { id: string; startTime: string; endTime: string; description: string; type: string; workOrderId: string | null };
type Machine = {
  id: string; name: string; description: string | null; category: string; isActive: boolean; maintenance: Period[];
  operatorsRequired: number; runsUnattended: boolean; maxBarDiameter: number | null; efficiency: number; targetEfficiency: number;
  maintenanceIntervalHours: number; maintenanceMinutes: number; hoursSinceMaintenance: number;
};
const PARAMS: [keyof Machine, string, string][] = [
  ["operatorsRequired", "Operators required", "1"], ["maxBarDiameter", "Bar capacity (mm)", "0.5"], ["efficiency", "Actual efficiency (0–1)", "0.01"],
  ["targetEfficiency", "Target efficiency (0–1)", "0.01"], ["maintenanceIntervalHours", "Maintenance interval (h)", "1"], ["maintenanceMinutes", "Maintenance duration (min)", "5"],
  ["hoursSinceMaintenance", "Hours since maintenance (h)", "0.5"],
];

/** Bakım sayacına göre durum: aralığın 1,5 katı aşılırsa planlayıcı arıza bekler. */
function maintenanceState(m: Machine) {
  const ratio = m.hoursSinceMaintenance / m.maintenanceIntervalHours;
  if (ratio >= 1.5) return { label: "Breakdown risk", cls: "bg-red-100 text-red-800", ratio };
  if (ratio >= 1) return { label: "Maintenance due", cls: "bg-yellow-100 text-yellow-900", ratio };
  return { label: "Normal", cls: "bg-green-100 text-green-800", ratio };
}
type Affected = { id: string; workOrder: string; scheduleId: string; scheduleStatus: string; startTime: string; endTime: string };

const empty = { machineId: "", startTime: "", endTime: "", type: "PLANNED", description: "" };

/** FR-05: Bakım mühendisi bakım dönemi kaydeder ve makine durumunu günceller. FR-06: etkilenen atamalar gösterilir. */
export default function MachinesPage() {
  const { data } = useSession();
  const role = data?.user?.role as Role | undefined;
  const canEdit = !!role && MAINTENANCE_ROLES.includes(role);
  const canEditParams = role === "PLANNER" || role === "ADMIN";
  const [machines, setMachines] = useState<Machine[]>([]);
  const [f, setF] = useState(empty);
  const [msg, setMsg] = useState("");
  const [affected, setAffected] = useState<Affected[] | null>(null);
  const [showPast, setShowPast] = useState(false);

  const load = () => fetch("/api/machines").then((r) => r.json()).then((d) => Array.isArray(d) && setMachines(d));
  useEffect(() => { load(); }, []);

  async function addMaintenance(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch(`/api/machines/${f.machineId}/maintenance`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, startTime: fromLocalInput(f.startTime).toISOString(), endTime: fromLocalInput(f.endTime).toISOString() }),
    });
    const j = await r.json();
    if (!r.ok) { setMsg(j.error); setAffected(null); return; }
    setMsg("Maintenance saved.");
    setAffected(j.affected);
    setF(empty);
    load();
  }

  async function toggle(m: Machine) {
    const r = await fetch(`/api/machines/${m.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: !m.isActive }) });
    setMsg(r.ok ? `${m.name} marked as ${m.isActive ? "out of service" : "available"}.` : (await r.json()).error);
    load();
  }

  async function saveParams(m: Machine, body: Record<string, unknown>) {
    const r = await fetch(`/api/machines/${m.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setMsg(r.ok ? `${m.name} updated.` : (await r.json()).error);
    load();
  }

  async function removeMachine(m: Machine) {
    if (!confirm(`Remove ${m.name}? A machine with history is retired (kept for reports) instead of deleted.`)) return;
    const r = await fetch(`/api/machines/${m.id}`, { method: "DELETE" });
    const j = await r.json();
    setMsg(!r.ok ? j.error : j.mode === "deleted" ? `${m.name} deleted.` : `${m.name} retired (out of service).${j.affected ? ` ${j.affected} future assignment(s) need rescheduling; planners were notified.` : ""}`);
    load();
  }

  async function removePeriod(p: Period) {
    if (!confirm("Delete this maintenance record?")) return;
    const r = await fetch(`/api/maintenance/${p.id}`, { method: "DELETE" });
    setMsg(r.ok ? "Maintenance record deleted." : (await r.json()).error);
    load();
  }

  const now = Date.now();

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Machines & Maintenance</h1>
      {canEditParams && <AddMachineForm onDone={(m) => { setMsg(m); load(); }} />}

      {canEdit && (
        <form onSubmit={addMaintenance} className="grid grid-cols-2 gap-2 rounded border bg-white p-3 text-sm md:grid-cols-6">
          <label className="flex flex-col">Machine
            <select required value={f.machineId} onChange={(e) => setF({ ...f, machineId: e.target.value })} className="rounded border px-2 py-1">
              <option value="">Select</option>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col">Start<input required type="datetime-local" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} className="rounded border px-2 py-1" /></label>
          <label className="flex flex-col">End<input required type="datetime-local" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} className="rounded border px-2 py-1" /></label>
          <label className="flex flex-col">Type
            <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="rounded border px-2 py-1">
              <option value="PLANNED">Planned maintenance</option><option value="BREAKDOWN">Breakdown</option>
            </select>
          </label>
          <label className="flex flex-col">Description<input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Hydraulic service" className="rounded border px-2 py-1" /></label>
          <div className="flex items-end"><button className="rounded bg-blue-600 px-3 py-1.5 text-white">Save Maintenance</button></div>
        </form>
      )}
      {msg && <p className="rounded bg-slate-100 p-2 text-sm">{msg}</p>}
      {affected && (
        affected.length === 0
          ? <p className="rounded bg-green-50 p-2 text-sm text-green-800">This maintenance does not affect any scheduled job.</p>
          : (
            <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <b>{affected.length} assignment(s) affected by this maintenance. Planners were notified.</b>
              <ul className="mt-1 list-disc pl-5">
                {affected.map((a) => <li key={a.id}>{a.workOrder} · {fmt(a.startTime)} – {fmt(a.endTime)} · <Link className="underline" href={`/schedules/${a.scheduleId}`}>open schedule</Link></li>)}
              </ul>
            </div>
          )
      )}

      <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />Show past maintenance too</label>
      <div className="grid gap-3 md:grid-cols-2">
        {machines.map((m) => {
          const periods = m.maintenance.filter((p) => showPast || +new Date(p.endTime) >= now);
          return (
            <div key={m.id} className="rounded border bg-white p-3 text-sm">
              <div className="flex items-center gap-2">
                <b>{m.name}</b><span className="rounded bg-slate-100 px-1.5 text-xs">{m.category}</span>
                <span className={`rounded-full px-2 text-xs ${m.isActive ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{m.isActive ? "Available" : "Out of service"}</span>
                {canEdit && <button onClick={() => toggle(m)} className="ml-auto text-xs text-blue-700 underline">{m.isActive ? "Mark out of service" : "Mark available"}</button>}
                {canEditParams && <button onClick={() => removeMachine(m)} className="text-xs text-red-600 underline" aria-label={`Remove ${m.name}`}>Remove</button>}
              </div>
              {m.description && <p className="text-slate-500">{m.description}</p>}
              {(() => {
                const st = maintenanceState(m);
                const low = m.efficiency < m.targetEfficiency;
                return (
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <div>Efficiency: <b className={low ? "text-red-700" : "text-green-700"}>{Math.round(m.efficiency * 100)}%</b> / target {Math.round(m.targetEfficiency * 100)}%
                      <div className="mt-0.5 h-1.5 rounded bg-slate-100"><div className={`h-1.5 rounded ${low ? "bg-red-500" : "bg-green-500"}`} style={{ width: `${Math.min(100, m.efficiency * 100)}%` }} /></div>
                      {low && <span className="text-red-700">Jobs take ~{Math.round((m.targetEfficiency / m.efficiency - 1) * 100)}% longer</span>}
                    </div>
                    <div>Maintenance: {Math.round(m.hoursSinceMaintenance)} / {m.maintenanceIntervalHours} h <span className={`rounded px-1 ${st.cls}`}>{st.label}</span>
                      <div className="mt-0.5 h-1.5 rounded bg-slate-100"><div className={`h-1.5 rounded ${st.ratio >= 1.5 ? "bg-red-500" : st.ratio >= 1 ? "bg-yellow-500" : "bg-blue-500"}`} style={{ width: `${Math.min(100, (st.ratio / 1.5) * 100)}%` }} /></div>
                      <span className="text-slate-500">Takes {m.maintenanceMinutes} min, in the last hour of the shift</span>
                    </div>
                    <div>Operators: {m.operatorsRequired}{m.runsUnattended && " · bar feeder, runs during breaks"}</div>
                    <div>{m.maxBarDiameter ? `Bar capacity Ø${m.maxBarDiameter} mm` : ""}</div>
                  </div>
                );
              })()}
              {canEdit && m.hoursSinceMaintenance > 0 && (
                <button onClick={() => saveParams(m, { hoursSinceMaintenance: 0 })} className="mt-1 text-xs text-blue-700 underline">Maintenance done, reset counter</button>
              )}
              {canEditParams && (
                <details className="mt-1 text-xs">
                  <summary className="cursor-pointer text-blue-700">Edit parameters</summary>
                  <form className="mt-1 grid grid-cols-2 gap-1" onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    saveParams(m, { ...Object.fromEntries(PARAMS.map(([k]) => [k, fd.get(k as string)])), runsUnattended: fd.get("runsUnattended") === "on" });
                  }}>
                    {PARAMS.map(([k, label, step]) => (
                      <label key={k} className="flex flex-col">{label}<input name={k} type="number" step={step} defaultValue={(m[k] as number | null) ?? ""} className="rounded border px-1" /></label>
                    ))}
                    <label className="flex items-center gap-1"><input name="runsUnattended" type="checkbox" defaultChecked={m.runsUnattended} />Runs during breaks</label>
                    <button className="col-span-2 rounded bg-blue-600 px-2 py-1 text-white">Save</button>
                  </form>
                </details>
              )}
              {(() => {
                const photo = machinePhoto(m);
                return photo && (
                  <figure className="relative mt-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.src} alt={m.description ?? m.name} title={creditLine(photo.src)} loading="lazy" className="h-40 w-full rounded bg-slate-50 object-contain" />
                    {photo.representative && <figcaption className="absolute left-1 top-1 rounded bg-white/80 px-1 text-xs text-slate-500">Representative photo</figcaption>}
                  </figure>
                );
              })()}
              {periods.length ? (
                <ul className="mt-2 divide-y">
                  {periods.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 py-1">
                      <span className={`rounded px-1 text-xs ${p.type === "BREAKDOWN" ? "bg-red-100 text-red-800" : "bg-yellow-100 text-yellow-800"}`}>{p.type === "BREAKDOWN" ? "Breakdown" : "Maintenance"}</span>
                      <span>{fmt(p.startTime)} – {fmt(p.endTime)}</span>
                      <span className="truncate text-slate-500">{p.description}</span>
                      {canEdit && !p.workOrderId && <button onClick={() => removePeriod(p)} className="ml-auto text-xs text-red-600">Delete</button>}
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-slate-400">No planned maintenance.</p>}
            </div>
          );
        })}
      </div>
      <details className="text-xs text-slate-500">
        <summary className="cursor-pointer">Photo credits</summary>
        <ul className="mt-1 space-y-0.5">
          {Object.entries(IMAGE_CREDITS).map(([src, c]) => (
            <li key={src}>{src.split("/").pop()}: {c.author}, {c.license}{c.source && <> — <a className="underline" href={c.source} target="_blank" rel="noreferrer">source</a></>}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
