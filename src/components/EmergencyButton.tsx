"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function EmergencyButton({ machines }: { machines: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [machineId, setMachineId] = useState(machines[0]?.id ?? "");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await fetch("/api/emergency", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ machineId, description }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: data.error ?? "Could not send the report" }); return; }
    setMsg({ ok: true, text: `Breakdown record created (${data.workOrder.code}). AI suggestion: ${data.suggestion ? `${data.suggestion.name} (score ${data.suggestion.score})` : "no suitable technician found"}. Planner and manager notified.` });
    setDescription("");
    router.refresh();
  }

  return (
    <>
      <button onClick={() => { setOpen(true); setMsg(null); }} className="rounded bg-red-600 px-4 py-2 font-medium text-white shadow hover:bg-red-700">⚠ Report Urgent Breakdown</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(false)}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold text-red-700">Report Urgent Breakdown</h2>
            <label className="block text-sm">Machine
              <select required className="mt-1 w-full rounded border p-2" value={machineId} onChange={(e) => setMachineId(e.target.value)}>
                {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className="block text-sm">Breakdown description
              <textarea required minLength={3} rows={4} className="mt-1 w-full rounded border p-2" placeholder="E.g. oil leak from the hydraulic unit, pressure dropping" value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <p className="text-xs text-slate-500">Submitting creates an urgent work order and the AI suggests the best technician.</p>
            {msg && <p className={`rounded p-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded border px-3 py-2 text-sm">Close</button>
              <button disabled={busy} className="rounded bg-red-600 px-3 py-2 text-sm text-white disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
