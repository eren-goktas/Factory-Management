"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import StatusBadge from "@/components/StatusBadge";
import ExportButtons from "@/components/ExportButtons";
import ScheduleGanttBoard, { DRAG_A, DRAG_WO, type GanttAssignment, type GanttCrew, type GanttMachine } from "@/components/ScheduleGanttBoard";
import { changeKind, CHANGE_META } from "@/lib/schedule-changes";
import { CONFLICT_TYPE_LABELS, type Conflict } from "@/lib/schedule-conflicts";
import type { PlanWarning } from "@/lib/planning-engine";
import { canReportProduction, isEditableSchedule, PLANNING_HORIZON_DAYS, PROGRESS_ROLES, WORK_ORDER_STATUSES, WORK_ORDER_STATUS_LABELS, POSITION_LABELS, type Position, type Role } from "@/lib/roles-and-statuses";
import { addDays, dayStart, isWorkday } from "@/lib/shift-calendar";
import { formatDate, formatHours } from "@/lib/date-format";
import { hoursLeftFor } from "@/lib/job-split";
import PersonName, { NameList, OWN_HIGHLIGHT } from "@/components/PersonName";
import PlaceJobDialog, { type PlaceRequest, type StaffOption } from "@/components/PlaceJobDialog";

type WO = { id: string; code: string; title: string | null; description: string; durationHours: number; status: string; type: string; machineCategory: string | null; dueDate: string | null; quantity: number | null; producedQty: number; scrapQty: number; priority: string };
type A = GanttAssignment & { workOrderId: string; isNew: boolean; isModified: boolean; lastApprovedStartTime: string | null; lastApprovedEndTime: string | null; lastApprovedMachineId: string | null; workOrder: GanttAssignment["workOrder"] & WO };
type Sched = { id: string; weekStart: string; status: string; notes: string | null; assignments: A[]; covered?: Record<string, { quantity: number; minutes: number }> };
type Absence = { id: string; date: string; reason: string; user: { id: string; name: string; position: string } };
type CrewRow = GanttCrew & { user: { id: string; name: string; position: string } };

const WARNING_STYLE: Record<string, string> = {
  BREAKDOWN: "bg-red-100 text-red-800", MAINTENANCE_POSTPONED: "bg-yellow-100 text-yellow-900", LOW_EFFICIENCY: "bg-orange-100 text-orange-900",
  NO_CREW: "bg-red-100 text-red-800", UNPLANNED: "bg-slate-200 text-slate-800", LATE: "bg-amber-100 text-amber-900",
};
const WARNING_LABEL: Record<string, string> = {
  BREAKDOWN: "Breakdown risk", MAINTENANCE_POSTPONED: "Maintenance postponed", LOW_EFFICIENCY: "Low efficiency", NO_CREW: "No crew", UNPLANNED: "Did not fit", LATE: "Will be late",
};

export default function ScheduleEditor({ params, searchParams }: { params: { id: string }; searchParams?: { day?: string } }) {
  const { data } = useSession();
  const role = data?.user?.role;
  const [s, setS] = useState<Sched | null>(null);
  const [machines, setMachines] = useState<GanttMachine[]>([]);
  const [wos, setWos] = useState<WO[]>([]);
  const [crew, setCrew] = useState<CrewRow[]>([]);
  const [absences, setAbsences] = useState<Absence[]>([]);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [warnings, setWarnings] = useState<PlanWarning[] | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const [selA, setSelA] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [placing, setPlacing] = useState<PlaceRequest | null>(null);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [dropBack, setDropBack] = useState(false);

  const load = useCallback(async () => {
    const [sr, cr, mr, kr, wr] = await Promise.all([
      fetch(`/api/schedules/${params.id}`), fetch(`/api/schedules/${params.id}/conflicts`), fetch(`/api/machines?scheduleId=${params.id}`),
      fetch(`/api/schedules/${params.id}/crew`), fetch("/api/work-orders"),
    ]);
    if (!sr.ok) { setMsg((await sr.json()).error); return; }
    const sched: Sched = await sr.json();
    setS(sched);
    setConflicts(cr.ok ? await cr.json() : []);
    if (mr.ok) setMachines(await mr.json());
    if (kr.ok) { const k = await kr.json(); setCrew(k.crew); setAbsences(k.absences); }
    if (wr.ok) { const w = await wr.json(); if (Array.isArray(w)) setWos(w); }
    const pr = await fetch("/api/staff");
    if (pr.ok) {
      const list: (StaffOption & { isActive: boolean })[] = await pr.json();
      if (Array.isArray(list)) setStaff(list.filter((p) => p.isActive && p.position !== "USTA").map(({ id, name, position }) => ({ id, name, position })));
    }
    // Varsayılan gün: ?day=yyyy-mm-dd verilmişse o gün (ör. uyarıdaki link), bu hafta ise bugün, değilse haftanın ilk iş günü
    setDay((d) => {
      if (d != null) return d;
      const ws = dayStart(+new Date(sched.weekStart));
      const wanted = searchParams?.day && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.day) ? dayStart(+new Date(`${searchParams.day}T12:00:00`)) : null;
      if (wanted != null) {
        const w = Math.round((wanted - ws) / 86_400_000);
        if (w >= 0 && w <= PLANNING_HORIZON_DAYS) return w;
      }
      const diff = Math.round((dayStart(Date.now()) - ws) / 86_400_000);
      return diff >= 0 && diff < 7 ? diff : 0;
    });
  }, [params.id, searchParams?.day]);
  useEffect(() => { load(); }, [load]);

  const editable = !!s && (role === "PLANNER" || role === "ADMIN") && isEditableSchedule(s.status);
  // FR-08: vardiya şefi aktif onaylı çizelgedeki işlerin ilerlemesini günceller
  const canReportProgress = !!s && s.status === "APPROVED" && PROGRESS_ROLES.includes(role as Role);
  const me = data?.user;
  const conflictIds = useMemo(() => new Set(conflicts.flatMap((c) => c.assignmentIds)), [conflicts]);
  const active = s?.assignments.filter((a) => !a.isRemoved) ?? [];
  // A job stays here until all its hours are placed: long jobs can be split over machines, people and days
  // Work the approved plan still does before this week does not count as unscheduled here
  const leftOf = (w: WO) => hoursLeftFor(w, active.filter((a) => a.workOrderId === w.id), s?.covered?.[w.id]);
  const unplanned = wos.filter((w) => w.type === "PRODUCTION" && w.status !== "COMPLETED" && leftOf(w) > 0);
  const weekStart = s ? dayStart(+new Date(s.weekStart)) : 0;
  const day0 = addDays(weekStart, day ?? 0);
  const dayAs = (s?.assignments ?? []).filter((a) => dayStart(+new Date(a.startTime)) === day0);
  const sel = s?.assignments.find((a) => a.id === selA);
  const dayCrew = crew.filter((c) => +new Date(c.date) === day0);
  const dayAbsent = absences.filter((a) => dayStart(+new Date(a.date)) === day0);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? "" : j.error ?? "An error occurred");
    await load();
    setBusy(false);
    return r.ok ? j : null;
  }

  /** Takes a placed job off the plan; its hours go back to the unscheduled list. */
  async function unschedule(id: string) {
    if (await call(`/api/schedules/${s!.id}/assignments/${id}`, "DELETE")) setSelA((cur) => (cur === id ? null : cur));
  }

  async function autoPlan() {
    if (s!.assignments.length && !confirm("Auto-planning rebuilds the assignments in this schedule. Continue?")) return;
    const r = await call(`/api/schedules/${s!.id}/auto-plan`, "POST");
    if (r) setWarnings(r.warnings);
  }

  if (!s || day == null) return <p>{msg || "Loading..."}</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/schedules" className="text-sm text-blue-600 underline">← Schedules</Link>
        <h1 className="text-2xl font-bold">Schedule — {new Date(s.weekStart).toLocaleDateString("en-GB")}</h1>
        <StatusBadge status={s.status} />
        <ExportButtons csvHref={`/api/export/schedule?scheduleId=${s.id}`} />
        <div className="ml-auto flex gap-2">
          {editable && (
            <button disabled={busy} onClick={autoPlan} className="rounded bg-emerald-600 px-4 py-2 text-sm text-white disabled:opacity-40"
              title="Fills the schedule using routing order, setter setup, cycle time, efficiency, crew, breaks and maintenance">⚡ Auto-Plan</button>
          )}
          {editable && (
            <button disabled={busy || conflicts.length > 0} onClick={() => call(`/api/schedules/${s.id}/submit`, "POST")} title={conflicts.length ? "Cannot submit until conflicts are resolved" : ""}
              className="rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-40">Submit for Approval</button>
          )}
          {s.status === "PENDING" && (role === "MANAGER" || role === "ADMIN") && <Link href={`/schedules/${s.id}/approve`} className="rounded bg-amber-500 px-4 py-2 text-sm text-white">Approval Screen</Link>}
        </div>
      </div>
      {s.notes && <p className="text-sm text-slate-600">Note: {s.notes}</p>}
      {msg && <p className="rounded bg-red-50 p-2 text-sm text-red-700">{msg}</p>}
      {!editable && <p className="text-sm text-slate-500">This schedule is shown read-only.{s.status === "APPROVED" || s.status === "PENDING" ? " Approved or pending schedules cannot be changed; edit a draft schedule to move jobs back to Unscheduled Work Orders." : ""}</p>}

      {warnings && (
        <details open className="rounded border bg-white p-3 text-sm">
          <summary className="cursor-pointer font-semibold">Auto-plan result: {active.length} assignments, {warnings.length} warnings</summary>
          <ul className="mt-2 space-y-1">
            {warnings.map((w, i) => <li key={i}><span className={`mr-2 rounded px-1.5 py-0.5 text-xs ${WARNING_STYLE[w.type]}`}>{WARNING_LABEL[w.type]}</span>{w.message}</li>)}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded border border-emerald-500 bg-emerald-100 px-2 py-1">Production</span>
        <span className="rounded border border-indigo-400 bg-indigo-100 px-2 py-1">Complex part</span>
        <span className="rounded bg-violet-300 px-2 py-1">Setter setup</span>
        <span className="rounded border border-red-600 bg-red-200 px-2 py-1">Conflict</span>
        <span className="rounded bg-yellow-200 px-2 py-1">Maintenance</span>
        <span className="rounded bg-red-200 px-2 py-1">Breakdown</span>
        <span className="rounded bg-slate-200 px-2 py-1">Break / lunch</span>
        <span className="px-2 py-1 text-slate-500">Bar-fed automatics keep running during breaks. Shift 08:00–19:00.</span>
      </div>

      <div className="flex gap-4">
        <aside className={`w-60 shrink-0 space-y-2 rounded ${dropBack ? "bg-amber-50 outline-dashed outline-2 outline-amber-400" : ""}`}
          onDragOver={editable ? (e) => { if (e.dataTransfer.types.includes(DRAG_A)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDropBack(true); } } : undefined}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropBack(false); }}
          onDrop={editable ? (e) => { setDropBack(false); const id = e.dataTransfer.getData(DRAG_A); if (id) { e.preventDefault(); unschedule(id); } } : undefined}>
          <h2 className="font-semibold">Unscheduled Work Orders ({unplanned.length})</h2>
          {editable && <p className="text-xs text-slate-500">Drag a card onto a machine row in the Gantt, then choose how many hours to place. The rest stays here. Drag blocks to move them, or drag a block back here to unschedule it.</p>}
          {dropBack && <p className="rounded bg-amber-100 p-2 text-xs font-medium text-amber-900">Drop here to move the job back to Unscheduled Work Orders.</p>}
          <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
            {unplanned.map((w) => (
              <div key={w.id} draggable={editable} onDragStart={(e) => { e.dataTransfer.setData(DRAG_WO, w.id); e.dataTransfer.effectAllowed = "copy"; }}
                className={`rounded border bg-white p-2 text-sm ${editable ? "cursor-grab hover:border-blue-400" : ""}`}>
                <b>{w.code}</b> · {leftOf(w) < w.durationHours ? <span className="text-amber-700">{formatHours(leftOf(w))} left of {formatHours(w.durationHours)}</span> : <>{formatHours(w.durationHours)}</>}{w.machineCategory && <> · <span className="rounded bg-slate-100 px-1">{w.machineCategory}</span></>}
                <br /><span className="text-slate-500">{w.title ?? w.description}</span>
                {w.quantity != null && w.producedQty > 0 && <><br /><span className="text-xs text-slate-500">Produced {w.producedQty - w.scrapQty}/{w.quantity}</span></>}
                {w.dueDate && <><br /><span className="text-xs text-slate-500">Due: {formatDate(w.dueDate)}</span></>}
              </div>
            ))}
            {!unplanned.length && <p className="text-sm text-slate-500">Everything is scheduled.</p>}
          </div>
        </aside>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap gap-1">
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDays(weekStart, i);
              const n = (s.assignments ?? []).filter((a) => !a.isRemoved && dayStart(+new Date(a.startTime)) === d).length;
              return (
                <button key={i} onClick={() => setDay(i)} className={`rounded px-2 py-1 text-xs ${day === i ? "bg-slate-800 text-white" : "border bg-white"} ${isWorkday(d) ? "" : "opacity-50"}`}>
                  {new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "2-digit" })} {n > 0 && <span className="opacity-70">({n})</span>}
                </button>
              );
            })}
          </div>

          <ScheduleGanttBoard day0={day0} machines={machines} assignments={dayAs} crew={crew} conflictIds={conflictIds} editable={editable && !busy}
            selected={selA} onSelect={setSelA} meId={me?.id}
            onCreate={(workOrderId, machineId, start) => {
              const w = wos.find((x) => x.id === workOrderId);
              if (!w) return;
              setPlacing({ workOrderId, code: w.code, machineName: machines.find((m) => m.id === machineId)?.name ?? "", start, hoursLeft: leftOf(w), totalHours: w.durationHours, machineId });
            }}
            onMove={(id, machineId, start) => call(`/api/schedules/${s.id}/assignments/${id}`, "PUT", { machineId, startTime: new Date(start).toISOString() })} />

          {placing && (
            <PlaceJobDialog key={`${placing.workOrderId}-${placing.start}`} req={placing} staff={staff} busy={busy} onCancel={() => setPlacing(null)}
              onPlace={async (hours, operatorIds) => {
                const p = placing;
                if (await call(`/api/schedules/${s.id}/assignments`, "POST", { workOrderId: p.workOrderId, machineId: p.machineId, startTime: new Date(p.start).toISOString(), hours, operatorIds })) setPlacing(null);
              }} />
          )}

          {sel && (
            <div className="rounded border border-blue-300 bg-blue-50 p-3 text-sm">
              <div className="flex items-center gap-2">
                <b>{sel.workOrder.code}</b> {sel.workOrder.title ?? sel.workOrder.description}
                {editable && !sel.isRemoved && <button disabled={busy} onClick={() => unschedule(sel.id)} className="ml-auto rounded border border-amber-400 bg-white px-2 py-0.5 text-xs text-amber-800 hover:bg-amber-100" title="Take this job off the plan and put it back in Unscheduled Work Orders">↩ Unschedule</button>}
                <button onClick={() => setSelA(null)} className={`${editable && !sel.isRemoved ? "" : "ml-auto "}text-slate-500`} title="Close">✕</button>
              </div>
              <p>{machines.find((m) => m.id === sel.machineId)?.name} · {new Date(sel.startTime).toLocaleString("en-GB")} – {new Date(sel.endTime).toLocaleTimeString("en-GB")}
                {sel.quantity != null && <> · {sel.quantity} pcs</>}</p>
              <p>Setup: {sel.setupMinutes ? `${sel.setupMinutes} min, ${sel.setupBy?.name ?? "no setter assigned"}` : "none"} · Operators: <NameList people={sel.operators.map((o) => o.user)} meId={me?.id} /></p>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded border bg-white p-3 text-sm">
              <h2 className="mb-1 font-semibold">Crew and lunch groups of the day</h2>
              {dayCrew.length === 0 && <p className="text-slate-500">No crew plan for this day (auto-planning builds the crew).</p>}
              {(["A", "B"] as const).map((g) => {
                const list = dayCrew.filter((c) => c.lunchGroup === g);
                if (!list.length) return null;
                return (
                  <p key={g}><b>Lunch {g}</b> ({g === "A" ? "12:45–13:45" : "13:45–14:45"}, {list.length} people): {list.map((c, i) => <span key={c.user.id}>{i > 0 && ", "}<PersonName name={c.user.name} me={c.user.id === me?.id} />{c.machineId ? ` (${machines.find((m) => m.id === c.machineId)?.name})` : c.user.position === "USTA" ? " (setter, all machines)" : " (standby)"}</span>)}</p>
                );
              })}
              {dayAbsent.length > 0 && <p className="mt-1 text-red-700"><b>Absent:</b> {dayAbsent.map((a, i) => <span key={a.id}>{i > 0 && ", "}<PersonName name={a.user.name} me={a.user.id === me?.id} /> ({POSITION_LABELS[a.user.position as Position] ?? a.user.position}, {a.reason})</span>)}</p>}
            </div>
            {conflicts.length > 0 ? (
              <div className="rounded border border-red-300 bg-red-50 p-3">
                <h2 className="font-semibold text-red-800">Conflicts ({conflicts.length})</h2>
                <div className="max-h-64 overflow-y-auto">
                  {conflicts.map((c) => (
                    <div key={c.id} className="mt-2 text-sm">
                      <p><span className="mr-2 rounded bg-red-200 px-1.5 py-0.5 text-xs font-medium text-red-900">{CONFLICT_TYPE_LABELS[c.type]}</span>{c.message}</p>
                      {editable && c.suggestions.map((sg, i) => (
                        <button key={i} onClick={() => call(`/api/schedules/${s.id}/assignments/${sg.assignmentId}`, "PUT", { machineId: sg.machineId, startTime: sg.startTime, endTime: sg.endTime })}
                          className="mr-2 mt-1 rounded border border-blue-300 bg-white px-2 py-1 text-xs text-blue-700">Suggestion: {sg.text}</button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ) : <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">No conflicts.</div>}
          </div>

          <h2 className="font-semibold">Assignments of the day ({dayAs.length})</h2>
          <ul className="divide-y rounded border bg-white text-sm">
            {dayAs.map((a) => {
              const k = changeKind(a);
              const own = a.operators.some((o) => o.user.id === me?.id);
              const mine = own || (!!me?.id && a.setupBy?.id === me.id);
              const canProd = s.status === "APPROVED" && me?.role && canReportProduction({ role: me.role, position: me.position }, own) && a.workOrder.quantity != null;
              return (
                <li key={a.id} className={`flex flex-wrap items-center gap-2 p-2 ${a.isRemoved ? "text-slate-400 line-through" : ""} ${conflictIds.has(a.id) ? "bg-red-50" : mine ? "bg-yellow-50" : ""}`}>
                  <span className="w-20">{CHANGE_META[k].icon} {CHANGE_META[k].label}</span>
                  <b>{a.workOrder.code}</b> · {machines.find((m) => m.id === a.machineId)?.name} · {new Date(a.startTime).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}–{new Date(a.endTime).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                  {a.quantity != null && <span className="text-slate-500">· {a.quantity} pcs</span>}
                  <span className="text-slate-500">· <NameList people={a.operators.map((o) => o.user)} meId={me?.id} empty="no operator" /></span>
                  {mine && <span className={`${OWN_HIGHLIGHT} text-xs`}>Your job</span>}
                  <span className="ml-auto flex items-center gap-2">
                    {canProd && <ProductionInput wo={a.workOrder} onSave={(producedQty, scrapQty) => call(`/api/work-orders/${a.workOrderId}/production`, "PUT", { producedQty, scrapQty })} />}
                    {canReportProgress && !a.isRemoved && (
                      <select aria-label={`${a.workOrder.code} progress status`} value={a.workOrder.status} onChange={(e) => call(`/api/work-orders/${a.workOrderId}`, "PUT", { status: e.target.value })} className="rounded border px-1 py-0.5 text-xs">
                        {WORK_ORDER_STATUSES.filter((st) => st !== "PENDING").map((st) => <option key={st} value={st}>{WORK_ORDER_STATUS_LABELS[st]}</option>)}
                      </select>
                    )}
                    {editable && !a.isRemoved && <button disabled={busy} onClick={() => unschedule(a.id)} className="text-amber-700" title="Take this job off the plan and put it back in Unscheduled Work Orders">↩ Unschedule</button>}
                    {editable && a.isRemoved && <button onClick={() => call(`/api/schedules/${s.id}/assignments/${a.id}`, "PUT", { isRemoved: false })} className="text-blue-600">Undo</button>}
                  </span>
                </li>
              );
            })}
            {!dayAs.length && <li className="p-2 text-slate-500">No assignments this day.</li>}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Sağlam adet sipariş adedine ulaşmazsa iş devam eder; kalan adet yeniden planlanır. */
function ProductionInput({ wo, onSave }: { wo: WO; onSave: (produced: number, scrap: number) => void }) {
  const [p, setP] = useState(String(wo.producedQty));
  const [sc, setSc] = useState(String(wo.scrapQty));
  return (
    <span className="flex items-center gap-1 text-xs" title="Produced / scrap (work order total)">
      <input aria-label={`${wo.code} produced`} value={p} onChange={(e) => setP(e.target.value)} className="w-16 rounded border px-1" inputMode="numeric" />
      <input aria-label={`${wo.code} scrap`} value={sc} onChange={(e) => setSc(e.target.value)} className="w-12 rounded border px-1" inputMode="numeric" />
      <span className="text-slate-500">/{wo.quantity}</span>
      <button onClick={() => onSave(Number(p), Number(sc))} className="rounded border px-1.5 hover:bg-slate-100">Save</button>
    </span>
  );
}
