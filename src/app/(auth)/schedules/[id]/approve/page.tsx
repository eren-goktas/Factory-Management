"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import StatusBadge from "@/components/StatusBadge";
import { changeKind, CHANGE_META } from "@/lib/changes";
import type { Conflict } from "@/lib/conflicts";

type A = { id: string; machineId: string; startTime: string; endTime: string; isRemoved: boolean; lastApprovedStartTime: string | null; lastApprovedEndTime: string | null; lastApprovedMachineId: string | null; workOrder: { code: string; description: string }; machine: { name: string } };
type S = { id: string; weekStart: string; status: string; notes: string | null; creator: { name: string }; assignments: A[] };

export default function ApprovePage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [s, setS] = useState<S | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/schedules/${params.id}`);
    if (!r.ok) return setMsg((await r.json()).error);
    setS(await r.json());
    setConflicts(await (await fetch(`/api/schedules/${params.id}/conflicts`)).json());
  }, [params.id]);
  useEffect(() => { load(); }, [load]);

  async function act(kind: "approve" | "reject") {
    const r = await fetch(`/api/schedules/${params.id}/${kind}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
    if (r.ok) router.push("/dashboard"); else setMsg((await r.json()).error);
  }

  if (!s) return <p>{msg || "Yükleniyor..."}</p>;
  const changed = s.assignments.map((a) => ({ a, k: changeKind(a) }));
  const count = (k: string) => changed.filter((c) => c.k === k).length;

  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/schedules" className="text-sm text-blue-600 underline">← Çizelgeler</Link>
      <h1 className="text-2xl font-bold">Çizelge Onayı</h1>
      <div className="grid grid-cols-2 gap-2 rounded border bg-white p-4 text-sm md:grid-cols-4">
        <div>Hafta: <b>{new Date(s.weekStart).toLocaleDateString("tr-TR")}</b></div>
        <div>Durum: <StatusBadge status={s.status} /></div>
        <div>Hazırlayan: <b>{s.creator?.name}</b></div>
        <div>Atama: <b>{s.assignments.filter((a) => !a.isRemoved).length}</b></div>
        <div>✚ Yeni: <b>{count("NEW")}</b></div><div>✎ Değişti: <b>{count("MODIFIED")}</b></div><div>✖ Kaldırıldı: <b>{count("REMOVED")}</b></div>
      </div>
      {s.notes && <p className="text-sm text-slate-600">Not: {s.notes}</p>}
      {conflicts.length > 0 && (
        <div className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <b>⚠ Bu çizelgede {conflicts.length} çakışma var. Çakışmalar giderilmeden onaylanamaz.</b>
          <ul className="mt-1 list-disc pl-5">{conflicts.map((c) => <li key={c.id}>{c.message}</li>)}</ul>
        </div>
      )}
      <h2 className="font-semibold">Değişiklikler</h2>
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr><th className="p-2">Değişiklik</th><th className="p-2">İş Emri</th><th className="p-2">Makine</th><th className="p-2">Zaman</th></tr></thead>
        <tbody>{changed.map(({ a, k }) => (
          <tr key={a.id} className={`border-t ${k === "REMOVED" ? "text-slate-400 line-through" : ""}`}>
            <td className="p-2">{CHANGE_META[k].icon} {CHANGE_META[k].label}</td>
            <td className="p-2">{a.workOrder.code} — {a.workOrder.description}</td>
            <td className="p-2">{a.machine.name}</td>
            <td className="p-2">{new Date(a.startTime).toLocaleString("tr-TR")} – {new Date(a.endTime).toLocaleTimeString("tr-TR")}</td>
          </tr>
        ))}</tbody>
      </table>
      {msg && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{msg}</p>}
      {s.status === "PENDING" ? (
        <div className="flex items-center gap-2">
          <button disabled={conflicts.length > 0} onClick={() => act("approve")} className="rounded bg-green-600 px-4 py-2 text-white disabled:cursor-not-allowed disabled:opacity-40">Onayla</button>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Red gerekçesi (isteğe bağlı)" className="flex-1 rounded border px-2 py-2 text-sm" />
          <button onClick={() => act("reject")} className="rounded bg-red-600 px-4 py-2 text-white">Reddet</button>
        </div>
      ) : <p className="text-sm text-slate-500">Bu çizelge onay beklemiyor.</p>}
    </div>
  );
}
