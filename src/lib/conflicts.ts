/**
 * Saf (DB'den bağımsız) çakışma tespiti ve çözüm önerisi mantığı.
 * Hem API hem istemci tarafında kullanılabilir; birim testleri tests/conflicts.test.ts içinde.
 */

export interface AssignmentLike {
  id: string;
  machineId: string;
  workOrderId?: string;
  startTime: Date | string;
  endTime: Date | string;
  isRemoved?: boolean;
  label?: string;
}

export interface MaintenanceLike {
  id: string;
  machineId: string;
  startTime: Date | string;
  endTime: Date | string;
  description?: string | null;
}

export interface MachineLike {
  id: string;
  name: string;
  isActive?: boolean;
}

export type ConflictType = "OVERLAP" | "MAINTENANCE";

export interface Suggestion {
  assignmentId: string;
  machineId: string;
  startTime: string;
  endTime: string;
  text: string;
}

export interface Conflict {
  id: string;
  type: ConflictType;
  machineId: string;
  assignmentIds: string[];
  maintenanceId?: string;
  startTime: string;
  endTime: string;
  message: string;
  suggestions: Suggestion[];
}

type TimeLike = Date | string | number;
const t = (d: TimeLike) => new Date(d).getTime();

/** [aStart, aEnd) ile [bStart, bEnd) aralıkları kesişiyor mu? Uç uca değmek çakışma sayılmaz. */
export function overlaps(aStart: TimeLike, aEnd: TimeLike, bStart: TimeLike, bEnd: TimeLike) {
  return t(aStart) < t(bEnd) && t(bStart) < t(aEnd);
}

function fmt(d: number) {
  return new Date(d).toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

export function detectConflicts(
  assignments: AssignmentLike[],
  maintenance: MaintenanceLike[],
  machines: MachineLike[] = [],
): Conflict[] {
  const active = assignments.filter((a) => !a.isRemoved);
  const machineName = (id: string) => machines.find((m) => m.id === id)?.name ?? id;
  const label = (a: AssignmentLike) => a.label ?? a.id;
  const conflicts: Conflict[] = [];

  // 1) Aynı makinede çakışan atamalar
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.machineId !== b.machineId) continue;
      if (!overlaps(a.startTime, a.endTime, b.startTime, b.endTime)) continue;
      const start = Math.max(t(a.startTime), t(b.startTime));
      const end = Math.min(t(a.endTime), t(b.endTime));
      // Daha geç başlayanı taşımayı öner
      const toMove = t(a.startTime) <= t(b.startTime) ? b : a;
      conflicts.push({
        id: `overlap:${a.id}:${b.id}`,
        type: "OVERLAP",
        machineId: a.machineId,
        assignmentIds: [a.id, b.id],
        startTime: new Date(start).toISOString(),
        endTime: new Date(end).toISOString(),
        message: `${machineName(a.machineId)} üzerinde ${label(a)} ile ${label(b)} aynı anda planlanmış (${fmt(start)} – ${fmt(end)}).`,
        suggestions: suggestFor(toMove, active, maintenance, machines),
      });
    }
  }

  // 2) Bakım dönemiyle örtüşen atamalar
  for (const a of active) {
    for (const m of maintenance) {
      if (m.machineId !== a.machineId) continue;
      if (!overlaps(a.startTime, a.endTime, m.startTime, m.endTime)) continue;
      conflicts.push({
        id: `maintenance:${a.id}:${m.id}`,
        type: "MAINTENANCE",
        machineId: a.machineId,
        assignmentIds: [a.id],
        maintenanceId: m.id,
        startTime: new Date(Math.max(t(a.startTime), t(m.startTime))).toISOString(),
        endTime: new Date(Math.min(t(a.endTime), t(m.endTime))).toISOString(),
        message: `${label(a)}, ${machineName(a.machineId)} makinesinin bakım dönemiyle örtüşüyor (${fmt(t(m.startTime))} – ${fmt(t(m.endTime))}${m.description ? `: ${m.description}` : ""}).`,
        suggestions: suggestFor(a, active, maintenance, machines),
      });
    }
  }

  return conflicts;
}

/** Bir makinede, verilen andan sonra süre kadar boş olan ilk başlangıcı bulur. */
export function findNextFreeSlot(
  machineId: string,
  from: number,
  durationMs: number,
  assignments: AssignmentLike[],
  maintenance: MaintenanceLike[],
  excludeId?: string,
): number {
  const busy = [
    ...assignments.filter((a) => a.machineId === machineId && a.id !== excludeId && !a.isRemoved),
    ...maintenance.filter((m) => m.machineId === machineId),
  ]
    .map((x) => [t(x.startTime), t(x.endTime)] as const)
    .sort((x, y) => x[0] - y[0]);

  let start = from;
  let moved = true;
  while (moved) {
    moved = false;
    for (const [bs, be] of busy) {
      if (start < be && bs < start + durationMs) {
        start = be;
        moved = true;
      }
    }
  }
  return start;
}

export function isSlotFree(
  machineId: string,
  start: number,
  end: number,
  assignments: AssignmentLike[],
  maintenance: MaintenanceLike[],
  excludeId?: string,
) {
  return (
    !assignments.some((a) => !a.isRemoved && a.id !== excludeId && a.machineId === machineId && overlaps(start, end, a.startTime, a.endTime)) &&
    !maintenance.some((m) => m.machineId === machineId && overlaps(start, end, m.startTime, m.endTime))
  );
}

function suggestFor(
  a: AssignmentLike,
  assignments: AssignmentLike[],
  maintenance: MaintenanceLike[],
  machines: MachineLike[],
): Suggestion[] {
  const start = t(a.startTime);
  const dur = t(a.endTime) - start;
  const suggestions: Suggestion[] = [];
  const name = (id: string) => machines.find((m) => m.id === id)?.name ?? id;
  const label = a.label ?? a.id;

  // Aynı saatte boş olan başka bir makine
  for (const m of machines) {
    if (m.id === a.machineId || m.isActive === false) continue;
    if (isSlotFree(m.id, start, start + dur, assignments, maintenance, a.id)) {
      suggestions.push({
        assignmentId: a.id, machineId: m.id,
        startTime: new Date(start).toISOString(), endTime: new Date(start + dur).toISOString(),
        text: `${label} işini aynı saatte ${name(m.id)} makinesine taşı`,
      });
      break;
    }
  }

  // Aynı makinede bir sonraki boş zaman dilimi
  const next = findNextFreeSlot(a.machineId, start, dur, assignments, maintenance, a.id);
  suggestions.push({
    assignmentId: a.id, machineId: a.machineId,
    startTime: new Date(next).toISOString(), endTime: new Date(next + dur).toISOString(),
    text: `${label} işini ${name(a.machineId)} üzerinde ${fmt(next)} saatine ertele`,
  });
  return suggestions;
}
