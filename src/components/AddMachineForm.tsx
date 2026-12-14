"use client";
import { useState } from "react";
import { MACHINE_CATEGORIES } from "@/lib/roles-and-statuses";

const empty = {
  name: "", description: "", category: "CNC", operatorsRequired: "1", runsUnattended: false, maxBarDiameter: "",
  efficiency: "0.9", targetEfficiency: "0.85", maintenanceIntervalHours: "40", maintenanceMinutes: "60",
};

/** Yeni makine formu (planlamacı/admin). Kaydedilen makine bir sonraki otomatik planlamada kullanılır. */
export default function AddMachineForm({ onDone }: { onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/machines", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error); return; }
    setErr(""); setF(empty); setOpen(false);
    onDone(`${j.name} added. Run Auto-Plan on a draft schedule to use it.`);
  }

  if (!open) return <button onClick={() => setOpen(true)} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">+ Add Machine</button>;
  const num = (k: keyof typeof empty, label: string, step: string) => (
    <label className="flex flex-col">{label}<input type="number" step={step} value={f[k] as string} onChange={set(k)} className="rounded border px-2 py-1" /></label>
  );
  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-2 rounded border border-blue-200 bg-blue-50/40 p-3 text-sm md:grid-cols-5" aria-label="Add machine">
      <h2 className="col-span-full font-semibold">New machine</h2>
      <label className="flex flex-col">Name<input required value={f.name} onChange={set("name")} placeholder="e.g. LATHE-05" className="rounded border px-2 py-1" /></label>
      <label className="flex flex-col">Type
        <select value={f.category} onChange={set("category")} className="rounded border px-2 py-1">{MACHINE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="col-span-2 flex flex-col md:col-span-3">Model / description<input value={f.description} onChange={set("description")} placeholder="e.g. Star SR-20 — Swiss-type lathe (Ø20 mm)" className="rounded border px-2 py-1" /></label>
      {num("operatorsRequired", "Operators required", "1")}
      {num("maxBarDiameter", "Bar capacity (mm, empty = none)", "0.5")}
      {num("efficiency", "Actual efficiency (0–1)", "0.01")}
      {num("targetEfficiency", "Target efficiency (0–1)", "0.01")}
      {num("maintenanceIntervalHours", "Maintenance interval (h)", "1")}
      {num("maintenanceMinutes", "Maintenance duration (min)", "5")}
      <label className="flex items-center gap-1"><input type="checkbox" checked={f.runsUnattended} onChange={set("runsUnattended")} />Bar feeder (runs during breaks)</label>
      <div className="col-span-full flex items-center gap-2">
        <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Save Machine</button>
        <button type="button" onClick={() => { setOpen(false); setErr(""); }} className="rounded border px-3 py-1.5">Cancel</button>
        {err && <span className="text-red-700">{err}</span>}
      </div>
    </form>
  );
}
