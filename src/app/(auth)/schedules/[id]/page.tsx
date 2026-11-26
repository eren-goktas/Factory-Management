"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import StatusBadge from "@/components/StatusBadge";
import { changeKind, CHANGE_META } from "@/lib/changes";
import type { Conflict } from "@/lib/conflicts";
import { EDITABLE_SCHEDULE_STATUSES, type ScheduleStatus } from "@/lib/constants";

type Machine = { id: string; name: string; maintenance: { id: string; startTime: string; endTime: string; description: string }[] };
type WO = { id: string; code: string; description: string; durationHours: number; status: string };
type A = { id: string; workOrderId: string; machineId: string; startTime: string; endTime: string; isRemoved: boolean; isNew: boolean; isModified: boolean; lastApprovedStartTime: string | null; lastApprovedEndTime: string | null; lastApprovedMachineId: string | null; workOrder: WO };
type Sched = { id: string; weekStart: string; status: string; notes: string | null; assignments: A[] };

const H = 3600_000;
const hit = (s: string, e: string, from: number) => +new Date(s) < from + H && from < +new Date(e);

export default function ScheduleEditor({ params }: { params: { id: string } }) {
  const { data } = useSession();
  const role = data?.user?.role;
  const [s, setS] = useState<Sched | null>(null);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [wos, setWos] = useState<WO[]>([]);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [day, setDay] = useState(0);
  const [selWo, setSelWo] = useState<string | null>(null);
  const [selA, setSelA] = useState<string | null>(null);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const [sr, mr, wr, cr] = await Promise.all([
      fetch(`/api/schedules/${params.id}`), fetch("/api/machines"), fetch("/api/work-orders"), fetch(`/api/schedules/${params.id}/conflicts`),
    ]);
    if (!sr.ok) { setMsg((await sr.json()).error); return; }
    setS(await sr.json()); setMachines(await mr.json()); setWos(wr.ok ? await wr.json() : []); setConflicts(await cr.json());
  }, [params.id]);
  useEffect(() => { load(); }, [load]);

  const editable = !!s && (role === "PLANNER" || role === "ADMIN") && EDITABLE_SCHEDULE_STATUSES.includes(s.status as ScheduleStatus);
  const conflictIds = useMemo(() => new Set(conflicts.flatMap((c) => c.assignmentIds)), [conflicts]);
  const active = s?.assignments.filter((a) => !a.isRemoved) ?? [];
  const unplanned = wos.filter((w) => w.status !== "COMPLETED" && !active.some((a) => a.workOrderId === w.id));
  const base = s ? new Date(s.weekStart).setHours(0, 0, 0, 0) + day * 24 * H : 0;

  async function call(url: string, method: string, body?: unknown) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? "" : j.error ?? "Hata oluştu");
    await load();
    return r.ok;
  }

  async function onCell(machineId: string, from: number, a?: A) {
    if (!editable) return;
    if (a) { setSelA(a.id === selA ? null : a.id); setSelWo(null); return; }
    if (selA) { await call(`/api/schedules/${params.id}/assignments/${selA}`, "PUT", { machineId, startTime: new Date(from).toISOString() }); setSelA(null); return; }
    if (selWo) { await call(`/api/schedules/${params.id}/assignments`, "POST", { workOrderId: selWo, machineId, startTime: new Date(from).toISOString() }); setSelWo(null); return; }
    setMsg("Önce soldan bir iş emri seçin.");
  }

  if (!s) return <p>{msg || "Yükleniyor..."}</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/schedules" className="text-sm text-blue-600 underline">← Çizelgeler</Link>
        <h1 className="text-2xl font-bold">Çizelge — {new Date(s.weekStart).toLocaleDateString("tr-TR")}</h1>
        <StatusBadge status={s.status} />
        {editable && (
          <button disabled={conflicts.length > 0} onClick={() => call(`/api/schedules/${s.id}/submit`, "POST")} title={conflicts.length ? "Çakışmalar çözülmeden gönderilemez" : ""}
            className="ml-auto rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-40">Onaya Gönder</button>
        )}
        {s.status === "PENDING" && (role === "MANAGER" || role === "ADMIN") && <Link href={`/schedules/${s.id}/approve`} className="ml-auto rounded bg-amber-500 px-4 py-2 text-sm text-white">Onay Ekranı</Link>}
      </div>
      {s.notes && <p className="text-sm text-slate-600">Not: {s.notes}</p>}
      {msg && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{msg}</p>}
      {!editable && <p className="text-sm text-slate-500">Bu çizelge salt okunur görüntüleniyor.</p>}
      <div className="flex gap-2 text-xs">
        <span className="rounded bg-green-200 px-2 py-1">Atanmış</span><span className="rounded bg-red-300 px-2 py-1">Çakışma</span><span className="rounded bg-yellow-200 px-2 py-1">Bakım</span>
        <span className="px-2 py-1">✚ Yeni · ✎ Değişti · ✖ Kaldırıldı</span>
      </div>

      <div className="flex gap-4">
        <aside className="w-60 shrink-0 space-y-2">
          <h2 className="font-semibold">Planlanmamış İş Emirleri</h2>
          {unplanned.map((w) => (
            <button key={w.id} disabled={!editable} onClick={() => { setSelWo(w.id === selWo ? null : w.id); setSelA(null); }}
              className={`block w-full rounded border p-2 text-left text-sm ${selWo === w.id ? "border-blue-600 bg-blue-50" : "bg-white"}`}>
              <b>{w.code}</b> · {w.durationHours} sa<br /><span className="text-slate-500">{w.description}</span>
            </button>
          ))}
          {!unplanned.length && <p className="text-sm text-slate-500">Tümü planlandı.</p>}
          {editable && <p className="text-xs text-slate-500">İş emri seçip boş hücreye tıklayın. Atamayı taşımak için atamaya, sonra hedef hücreye tıklayın.</p>}
        </aside>

        <div className="flex-1 overflow-x-auto">
          <div className="mb-2 flex gap-1">
            {Array.from({ length: 7 }, (_, i) => (
              <button key={i} onClick={() => setDay(i)} className={`rounded px-2 py-1 text-xs ${day === i ? "bg-slate-800 text-white" : "bg-white border"}`}>
                {new Date(new Date(s.weekStart).setHours(0, 0, 0, 0) + i * 24 * H).toLocaleDateString("tr-TR", { weekday: "short", day: "2-digit", month: "2-digit" })}
              </button>
            ))}
          </div>
          <table className="border-collapse text-xs">
            <thead><tr><th className="sticky left-0 border bg-slate-100 p-1">Makine</th>{Array.from({ length: 24 }, (_, h) => <th key={h} className="border bg-slate-100 p-1">{String(h).padStart(2, "0")}</th>)}</tr></thead>
            <tbody>
              {machines.map((m) => (
                <tr key={m.id}>
                  <td className="sticky left-0 border bg-white p-1 font-medium">{m.name}</td>
                  {Array.from({ length: 24 }, (_, h) => {
                    const from = base + h * H;
                    const a = active.find((x) => x.machineId === m.id && hit(x.startTime, x.endTime, from));
                    const mt = m.maintenance.find((x) => hit(x.startTime, x.endTime, from));
                    const removed = s.assignments.find((x) => x.isRemoved && x.machineId === m.id && hit(x.startTime, x.endTime, from));
                    const isStart = a && +new Date(a.startTime) >= from;
                    const color = a ? (conflictIds.has(a.id) ? "bg-red-300" : "bg-green-200") : mt ? "bg-yellow-200" : "bg-white hover:bg-slate-100";
                    const k = a ? changeKind(a) : removed ? "REMOVED" : "UNCHANGED";
                    return (
                      <td key={h} onClick={() => onCell(m.id, from, a)} title={a ? `${a.workOrder.code} ${new Date(a.startTime).toLocaleTimeString("tr-TR")}–${new Date(a.endTime).toLocaleTimeString("tr-TR")}` : mt?.description}
                        className={`h-9 w-11 cursor-pointer border text-center ${color} ${a && a.id === selA ? "ring-2 ring-blue-600" : ""}`}>
                        {a && isStart ? <span>{CHANGE_META[k].icon} {a.workOrder.code}</span> : !a && removed ? <span className="text-slate-400 line-through">✖</span> : !a && mt ? "Bakım" : ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="mt-4 font-semibold">Atamalar</h2>
          <ul className="divide-y rounded border bg-white text-sm">
            {s.assignments.map((a) => {
              const k = changeKind(a);
              return (
                <li key={a.id} className={`flex items-center gap-2 p-2 ${a.isRemoved ? "text-slate-400 line-through" : ""} ${conflictIds.has(a.id) ? "bg-red-50" : ""}`}>
                  <span className="w-20">{CHANGE_META[k].icon} {CHANGE_META[k].label}</span>
                  <b>{a.workOrder.code}</b> · {machines.find((m) => m.id === a.machineId)?.name} · {new Date(a.startTime).toLocaleString("tr-TR")} – {new Date(a.endTime).toLocaleTimeString("tr-TR")}
                  {editable && !a.isRemoved && <button onClick={() => call(`/api/schedules/${s.id}/assignments/${a.id}`, "DELETE")} className="ml-auto text-red-600" title="Kaldır">✖ Kaldır</button>}
                  {editable && a.isRemoved && <button onClick={() => call(`/api/schedules/${s.id}/assignments/${a.id}`, "PUT", { isRemoved: false })} className="ml-auto text-blue-600">Geri Al</button>}
                </li>
              );
            })}
          </ul>

          {conflicts.length > 0 && (
            <div className="mt-4 rounded border border-red-300 bg-red-50 p-3">
              <h2 className="font-semibold text-red-800">Çakışmalar ({conflicts.length})</h2>
              {conflicts.map((c) => (
                <div key={c.id} className="mt-2 text-sm">
                  <p>{c.message}</p>
                  {editable && c.suggestions.map((sg, i) => (
                    <button key={i} onClick={() => call(`/api/schedules/${s.id}/assignments/${sg.assignmentId}`, "PUT", { machineId: sg.machineId, startTime: sg.startTime, endTime: sg.endTime })}
                      className="mr-2 mt-1 rounded border border-blue-300 bg-white px-2 py-1 text-xs text-blue-700">Öneri: {sg.text}</button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
