"use client";
import { useEffect, useState } from "react";
import { PRIORITY_LABELS, WORK_ORDER_STATUS_LABELS, type Priority, type WorkOrderStatus } from "@/lib/constants";

type WO = { id: string; code: string; description: string; durationHours: number; status: string; priority: string; machine: { name: string } | null; worker: { name: string } | null };
const empty = { code: "", description: "", durationHours: "4", priority: "MEDIUM" };

export default function WorkOrdersPage() {
  const [items, setItems] = useState<WO[]>([]);
  const [f, setF] = useState(empty);
  const [msg, setMsg] = useState("");
  const load = () => fetch("/api/work-orders").then((r) => r.json()).then(setItems);
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/work-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    if (r.ok) { setF(empty); setMsg("İş emri oluşturuldu."); } else setMsg((await r.json()).error);
    load();
  }
  async function remove(id: string) {
    if (!confirm("İş emri silinsin mi?")) return;
    await fetch(`/api/work-orders/${id}`, { method: "DELETE" }); load();
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">İş Emirleri</h1>
      <form onSubmit={create} className="flex flex-wrap items-end gap-2 rounded border bg-white p-3 text-sm">
        <input required placeholder="Kod (ör. WO-006)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className="rounded border px-2 py-1" />
        <input required placeholder="Açıklama" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="flex-1 rounded border px-2 py-1" />
        <label>Süre (saat)<input type="number" min={1} required value={f.durationHours} onChange={(e) => setF({ ...f, durationHours: e.target.value })} className="ml-1 w-16 rounded border px-2 py-1" /></label>
        <select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} className="rounded border px-2 py-1">
          {Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="rounded bg-blue-600 px-3 py-1.5 text-white">Oluştur</button>
        {msg && <span className="w-full text-slate-600">{msg}</span>}
      </form>
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr><th className="p-2">Kod</th><th className="p-2">Açıklama</th><th className="p-2">Süre</th><th className="p-2">Öncelik</th><th className="p-2">Durum</th><th className="p-2">Makine</th><th className="p-2"></th></tr></thead>
        <tbody>{items.map((w) => (
          <tr key={w.id} className="border-t">
            <td className="p-2 font-medium"><a className="text-blue-700 hover:underline" href={`/work-orders/${w.id}`}>{w.code}</a></td><td className="p-2">{w.description}</td><td className="p-2">{w.durationHours} sa</td>
            <td className="p-2">{PRIORITY_LABELS[w.priority as Priority] ?? w.priority}</td>
            <td className="p-2">{WORK_ORDER_STATUS_LABELS[w.status as WorkOrderStatus] ?? w.status}</td>
            <td className="p-2">{w.machine?.name ?? "—"}</td>
            <td className="p-2"><button onClick={() => remove(w.id)} className="text-red-600">Sil</button></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
