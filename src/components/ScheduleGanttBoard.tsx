"use client";
/**
 * Günlük Gantt şeridi (08:00–19:00). Satırlar makineler; molalar, yemek ve bakım gölgeli gösterilir.
 * Düzenlenebilir çizelgede: soldaki iş emri kartı satıra sürüklenince yeni atama, blok sürüklenince taşıma yapılır.
 * Bırakılan nokta 15 dakikaya yuvarlanır.
 */
import { useState } from "react";
import PersonName, { NameList } from "@/components/PersonName";
import { atMinute, formatClock, LUNCH_WINDOWS, machinePauses, MINUTE_MS, WORKDAY_END_MIN, WORKDAY_START_MIN, type LunchGroup } from "@/lib/shift-calendar";

export type GanttMachine = {
  id: string; name: string; description: string | null; category: string; operatorsRequired: number; runsUnattended: boolean;
  efficiency: number; targetEfficiency: number;
  maintenance: { id: string; startTime: string; endTime: string; description: string; type: string }[];
};
export type GanttAssignment = {
  id: string; machineId: string; startTime: string; endTime: string; isRemoved: boolean; setupMinutes: number; quantity: number | null;
  workOrder: { code: string; title: string | null; description: string; part: { complexity: string } | null };
  setupBy: { id?: string; name: string } | null; operators: { user: { id: string; name: string } }[];
};
export type GanttCrew = { date: string; machineId: string | null; lunchGroup: string; user: { id: string; name: string } };

const PX_PER_MIN = 1.6;
const SNAP_MIN = 15;
const SPAN = WORKDAY_END_MIN - WORKDAY_START_MIN;
const WIDTH = SPAN * PX_PER_MIN;
const HOURS = Array.from({ length: SPAN / 60 + 1 }, (_, i) => WORKDAY_START_MIN + i * 60);
export const DRAG_WO = "application/x-work-order";
/** Drag data for an assignment block (moved on the Gantt, or dropped back on the unscheduled list). */
export const DRAG_A = "application/x-assignment";

export default function ScheduleGanttBoard({ day0, machines, assignments, crew, conflictIds, editable, selected, onSelect, onCreate, onMove, meId }: {
  day0: number;
  machines: GanttMachine[];
  assignments: GanttAssignment[];
  crew: GanttCrew[];
  conflictIds: Set<string>;
  editable: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (workOrderId: string, machineId: string, start: number) => void;
  onMove: (assignmentId: string, machineId: string, start: number) => void;
  /** The signed-in person: their name and their own jobs are highlighted. */
  meId?: string | null;
}) {
  const [hover, setHover] = useState<{ machineId: string; minute: number } | null>(null);
  const [grab, setGrab] = useState(0); // Bloğun tutulduğu noktanın başlangıca uzaklığı (dakika)
  const winStart = atMinute(day0, WORKDAY_START_MIN), winEnd = atMinute(day0, WORKDAY_END_MIN);
  const x = (ms: number) => ((Math.min(Math.max(ms, winStart), winEnd) - winStart) / MINUTE_MS) * PX_PER_MIN;
  const visible = (s: string, e: string) => +new Date(s) < winEnd && +new Date(e) > winStart;
  const todayCrew = crew.filter((c) => +new Date(c.date) === day0);

  const minuteAt = (e: React.DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const raw = WORKDAY_START_MIN + (e.clientX - rect.left) / PX_PER_MIN - grab;
    return Math.min(WORKDAY_END_MIN - SNAP_MIN, Math.max(WORKDAY_START_MIN, Math.round(raw / SNAP_MIN) * SNAP_MIN));
  };

  return (
    <div className="overflow-x-auto rounded border bg-white">
      <div style={{ width: WIDTH + 176 }}>
        {/* Saat cetveli ve ortak pencereler */}
        <div className="flex border-b bg-slate-50 text-[11px] text-slate-500">
          <div className="w-44 shrink-0 border-r px-2 py-1 font-medium text-slate-700">Machine</div>
          <div className="relative h-10" style={{ width: WIDTH }}>
            {HOURS.map((m) => (
              <span key={m} className="absolute top-0.5 -translate-x-1/2" style={{ left: (m - WORKDAY_START_MIN) * PX_PER_MIN }}>{formatClock(m)}</span>
            ))}
            {(Object.keys(LUNCH_WINDOWS) as LunchGroup[]).map((g) => (
              <span key={g} className="absolute bottom-0.5 rounded bg-orange-100 px-1 text-orange-800"
                style={{ left: (LUNCH_WINDOWS[g][0] - WORKDAY_START_MIN) * PX_PER_MIN, width: (LUNCH_WINDOWS[g][1] - LUNCH_WINDOWS[g][0]) * PX_PER_MIN }}>
                Lunch {g}
              </span>
            ))}
          </div>
        </div>

        {machines.map((m) => {
          const ops = todayCrew.filter((c) => c.machineId === m.id);
          const pauses = machinePauses(day0, { unattended: m.runsUnattended, crewGroups: ops.map((c) => c.lunchGroup as LunchGroup) });
          const rowAs = assignments.filter((a) => a.machineId === m.id && !a.isRemoved && visible(a.startTime, a.endTime));
          const removed = assignments.filter((a) => a.machineId === m.id && a.isRemoved && visible(a.startTime, a.endTime));
          const low = m.efficiency < m.targetEfficiency;
          return (
            <div key={m.id} className="flex border-b last:border-b-0">
              <div className="w-44 shrink-0 border-r px-2 py-1 text-xs">
                <div className="font-semibold">{m.name} <span className="font-normal text-slate-400">{m.category}</span></div>
                <div className="truncate text-slate-500" title={m.description ?? ""}>{m.description?.split(" — ")[0]}</div>
                <div className={low ? "text-red-600" : "text-slate-500"} title="Actual efficiency / target">
                  Eff. {Math.round(m.efficiency * 100)}%{low && ` (target ${Math.round(m.targetEfficiency * 100)}%)`}
                </div>
                <div className="truncate text-slate-500" title={ops.map((c) => `${c.user.name} (lunch ${c.lunchGroup})`).join(", ")}>
                  👷 {ops.length ? ops.map((c, i) => <span key={c.user.id}>{i > 0 && ", "}<PersonName name={c.user.name} me={c.user.id === meId} short />·{c.lunchGroup}</span>) : "—"} {m.operatorsRequired > 1 && <span className="text-slate-400">/{m.operatorsRequired}</span>}
                </div>
              </div>
              <div
                className="relative h-[72px]"
                style={{ width: WIDTH, backgroundImage: "repeating-linear-gradient(90deg, transparent 0, transparent 95px, #e2e8f0 95px, #e2e8f0 96px)" }}
                onDragOver={editable ? (e) => { e.preventDefault(); const minute = minuteAt(e); if (hover?.machineId !== m.id || hover.minute !== minute) setHover({ machineId: m.id, minute }); } : undefined}
                onDragLeave={() => setHover(null)}
                onDrop={editable ? (e) => {
                  e.preventDefault();
                  const start = atMinute(day0, minuteAt(e));
                  setHover(null);
                  const wo = e.dataTransfer.getData(DRAG_WO), a = e.dataTransfer.getData(DRAG_A);
                  if (wo) onCreate(wo, m.id, start); else if (a) onMove(a, m.id, start);
                } : undefined}
                onClick={() => onSelect(null)}
              >
                {pauses.map(([s, e], i) => (
                  <div key={i} className="absolute inset-y-0 bg-slate-200/70" style={{ left: x(s), width: x(e) - x(s) }} title={`Break ${new Date(s).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`} />
                ))}
                {m.maintenance.filter((mt) => visible(mt.startTime, mt.endTime)).map((mt) => (
                  <div key={mt.id} title={mt.description}
                    className={`absolute inset-y-1 overflow-hidden rounded px-1 text-[10px] leading-tight ${mt.type === "BREAKDOWN" ? "bg-red-200 text-red-900" : "bg-yellow-200 text-yellow-900"}`}
                    style={{ left: x(+new Date(mt.startTime)), width: Math.max(4, x(+new Date(mt.endTime)) - x(+new Date(mt.startTime))), backgroundImage: "repeating-linear-gradient(45deg, transparent 0 6px, rgba(255,255,255,.45) 6px 12px)" }}>
                    {mt.type === "BREAKDOWN" ? "⚠ Breakdown" : "🔧 Maintenance"}
                  </div>
                ))}
                {removed.map((a) => (
                  <div key={a.id} className="absolute bottom-1 h-2 rounded border border-dashed border-slate-400" style={{ left: x(+new Date(a.startTime)), width: x(+new Date(a.endTime)) - x(+new Date(a.startTime)) }} title={`✖ Removed: ${a.workOrder.code}`} />
                ))}
                {rowAs.map((a) => {
                  const s = +new Date(a.startTime), e = +new Date(a.endTime);
                  const left = x(s), width = Math.max(6, x(e) - left);
                  const setupW = a.setupMinutes ? Math.min(width, x(s + a.setupMinutes * MINUTE_MS) - left) : 0;
                  const bad = conflictIds.has(a.id);
                  const complex = a.workOrder.part?.complexity === "COMPLEX";
                  const mine = !!meId && (a.operators.some((o) => o.user.id === meId) || a.setupBy?.id === meId);
                  const tip = [
                    `${a.workOrder.code} — ${a.workOrder.title ?? a.workOrder.description}`,
                    `${new Date(s).toLocaleString("en-GB")} – ${new Date(e).toLocaleTimeString("en-GB")}`,
                    a.quantity != null ? `${a.quantity} pcs` : "",
                    a.setupMinutes ? `Setup ${a.setupMinutes} min${a.setupBy ? ` (${a.setupBy.name})` : ""}` : "No setup (same part continues)",
                    `Operators: ${a.operators.map((o) => o.user.name).join(", ") || "—"}`,
                  ].filter(Boolean).join("\n");
                  return (
                    <div key={a.id} title={tip} draggable={editable}
                      onDragStart={(ev) => { ev.dataTransfer.setData(DRAG_A, a.id); ev.dataTransfer.effectAllowed = "move"; setGrab((ev.clientX - ev.currentTarget.getBoundingClientRect().left) / PX_PER_MIN); }}
                      onDragEnd={() => { setGrab(0); setHover(null); }}
                      onClick={(ev) => { ev.stopPropagation(); onSelect(a.id === selected ? null : a.id); }}
                      className={`absolute inset-y-2 flex overflow-hidden rounded border text-[11px] leading-tight shadow-sm ${editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}
                        ${bad ? "border-red-600 bg-red-200 text-red-950" : complex ? "border-indigo-400 bg-indigo-100 text-indigo-950" : "border-emerald-500 bg-emerald-100 text-emerald-950"}
                        ${a.id === selected ? "ring-2 ring-blue-600" : mine ? "ring-2 ring-yellow-400" : ""}`}
                      style={{ left, width }}>
                      {setupW > 0 && <div className="h-full shrink-0 bg-violet-300/80" style={{ width: setupW }} title={`Setup ${a.setupMinutes} min`} />}
                      <div className="min-w-0 px-1 py-0.5">
                        <div className="truncate font-semibold">{a.workOrder.code}</div>
                        <div className="truncate">{a.quantity != null ? `${a.quantity} pcs` : ""} <NameList people={a.operators.map((o) => o.user)} meId={meId} short empty="" /></div>
                        {a.setupBy && <div className="truncate text-violet-800">⚙ <PersonName name={a.setupBy.name} me={!!meId && a.setupBy.id === meId} short /></div>}
                      </div>
                    </div>
                  );
                })}
                {hover?.machineId === m.id && (
                  <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-blue-600" style={{ left: (hover.minute - WORKDAY_START_MIN) * PX_PER_MIN }}>
                    <span className="absolute -top-0.5 left-1 rounded bg-blue-600 px-1 text-[10px] text-white">{formatClock(hover.minute)}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
