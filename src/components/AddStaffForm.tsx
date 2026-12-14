"use client";
import { useState } from "react";
import { MACHINE_CATEGORIES, POSITION_LABELS, POSITIONS } from "@/lib/roles-and-statuses";

const OTHER_SKILLS = ["MECHANICAL", "HYDRAULIC", "ELECTRICAL", "PNEUMATIC", "PLC", "OPERATOR"];
const empty = { name: "", email: "", password: "", position: "OPERATOR", lunchGroup: "A", skills: [] as string[] };

/** UC-10: yeni atölye çalışanı. Mevki ve makine yetkinlikleri planlayıcının ekip kurmasında kullanılır. */
export default function AddStaffForm({ onDone }: { onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const [err, setErr] = useState("");
  const toggle = (s: string) => setF({ ...f, skills: f.skills.includes(s) ? f.skills.filter((x) => x !== s) : [...f.skills, s] });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/staff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, skills: f.skills.join(",") }) });
    const j = await r.json();
    if (!r.ok) { setErr(j.error); return; }
    setErr(""); setF(empty); setOpen(false);
    onDone(`${j.name} added as ${POSITION_LABELS[j.position as keyof typeof POSITION_LABELS]}. Run Auto-Plan to include them in the crew.`);
  }

  if (!open) return <button onClick={() => setOpen(true)} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">+ Add Employee</button>;
  return (
    <form onSubmit={submit} className="space-y-2 rounded border border-blue-200 bg-blue-50/40 p-3 text-sm" aria-label="Add employee">
      <h2 className="font-semibold">New employee</h2>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <label className="flex flex-col">Full name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="rounded border px-2 py-1" /></label>
        <label className="flex flex-col">Email<input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="rounded border px-2 py-1" /></label>
        <label className="flex flex-col">Initial password<input required type="password" minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="min 8 characters" className="rounded border px-2 py-1" /></label>
        <label className="flex flex-col">Position
          <select value={f.position} onChange={(e) => setF({ ...f, position: e.target.value })} className="rounded border px-2 py-1">{POSITIONS.map((p) => <option key={p} value={p}>{POSITION_LABELS[p]}</option>)}</select>
        </label>
        <label className="flex flex-col">Lunch group
          <select value={f.lunchGroup} onChange={(e) => setF({ ...f, lunchGroup: e.target.value })} className="rounded border px-2 py-1"><option value="A">A (12:45–13:45)</option><option value="B">B (13:45–14:45)</option></select>
        </label>
      </div>
      <fieldset className="flex flex-wrap gap-3 text-xs">
        <legend className="mb-1 text-sm">Skills (machine types the person may run, plus maintenance skills)</legend>
        {[...MACHINE_CATEGORIES, ...OTHER_SKILLS].map((s) => (
          <label key={s} className="flex items-center gap-1"><input type="checkbox" checked={f.skills.includes(s)} onChange={() => toggle(s)} />{s}</label>
        ))}
      </fieldset>
      <div className="flex items-center gap-2">
        <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Save Employee</button>
        <button type="button" onClick={() => { setOpen(false); setErr(""); }} className="rounded border px-3 py-1.5">Cancel</button>
        {err && <span className="text-red-700">{err}</span>}
      </div>
    </form>
  );
}
