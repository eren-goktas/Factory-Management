/**
 * Saf (DB'den bağımsız) çakışma tespiti ve çözüm önerisi mantığı.
 * Hem API hem istemci tarafında kullanılabilir; birim testleri tests/ altında.
 *
 * Kurallar (Lab 3):
 *  - BR-01 OVERLAP: aynı makinede aynı anda iki iş olamaz.
 *  - BR-02 MAINTENANCE: bakım/arıza dönemiyle örtüşen iş olamaz.
 *  - BR-03 SHIFT: iş tek bir personelli vardiyanın içinde kalmalıdır (Lab 5 SC-02 / TC-03).
 *  - FR-03 MACHINE_TYPE: iş, gerekli makine tipine (ve torna çubuk çapı kapasitesine) uygun bir makineye atanmalıdır.
 *  - SEQUENCE: operasyon sırası; sonraki operasyon önceki bitmeden başlayamaz.
 *  - OPERATOR: bir operatör aynı anda iki makinede olamaz. ABSENCE: o gün gelmeyen operatöre iş verilemez.
 *  - STAFF: makinede gereken sayıda operatör olmalıdır.
 *  - INACTIVE: a deactivated (former) employee must not stay on a job that has not finished yet.
 */

export interface AssignmentLike {
  id: string;
  machineId: string;
  workOrderId?: string;
  startTime: Date | string;
  endTime: Date | string;
  isRemoved?: boolean;
  label?: string;
  /** İş emrinin gerektirdiği makine tipi; boşsa kontrol edilmez. */
  requiredCategory?: string | null;
  /** Parçanın çubuk çapı (mm); makinenin kapasitesini aşmamalı. */
  requiredDiameter?: number | null;
  /** Önceki operasyonun iş emri. */
  predecessorWorkOrderId?: string | null;
  /** Atamadaki operatörler; verilmezse operatör kuralları kontrol edilmez. */
  operatorIds?: string[];
  /** Setter (usta) who does the setup, if any. */
  setupById?: string | null;
}

export interface ConflictExtras {
  absences?: { userId: string; date: Date | string }[];
  people?: { id: string; name: string }[];
  /** Deactivated employees; their jobs that end after `now` are reported as INACTIVE. */
  inactiveIds?: string[];
  now?: Date | string | number;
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
  category?: string | null;
  maxBarDiameter?: number | null;
  operatorsRequired?: number;
}

export interface ShiftLike {
  id: string;
  name?: string;
  startTime: Date | string;
  endTime: Date | string;
  isStaffed?: boolean;
}

export type ConflictType = "OVERLAP" | "MAINTENANCE" | "SHIFT" | "MACHINE_TYPE" | "SEQUENCE" | "OPERATOR" | "ABSENCE" | "STAFF" | "INACTIVE";

export const CONFLICT_TYPE_LABELS: Record<ConflictType, string> = {
  OVERLAP: "Machine overlap",
  MAINTENANCE: "Maintenance/breakdown overlap",
  SHIFT: "Shift boundary",
  MACHINE_TYPE: "Machine type mismatch",
  SEQUENCE: "Operation sequence",
  OPERATOR: "Operator double-booked",
  ABSENCE: "Operator absent",
  INACTIVE: "Employee no longer active",
  STAFF: "Missing operator",
};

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
const iso = (n: number) => new Date(n).toISOString();

/** [aStart, aEnd) ile [bStart, bEnd) aralıkları kesişiyor mu? Uç uca değmek çakışma sayılmaz. */
export function overlaps(aStart: TimeLike, aEnd: TimeLike, bStart: TimeLike, bEnd: TimeLike) {
  return t(aStart) < t(bEnd) && t(bStart) < t(aEnd);
}

function fmt(d: number) {
  return new Date(d).toLocaleString("en-GB", {
    timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

const staffedOnly = (shifts: ShiftLike[]) => shifts.filter((s) => s.isStaffed !== false);

/** Aralık tek bir personelli vardiyanın içinde mi? Hiç vardiya tanımlı değilse kontrol yapılmaz. */
export function fitsShift(start: TimeLike, end: TimeLike, shifts: ShiftLike[]) {
  if (!shifts.length) return true;
  return staffedOnly(shifts).some((s) => t(s.startTime) <= t(start) && t(end) <= t(s.endTime));
}

/** Makine, işin gerektirdiği tipe ve çubuk çapına uygun mu? Bilinmeyen değerler uygun sayılır. */
export function machineFits(a: Pick<AssignmentLike, "requiredCategory" | "requiredDiameter">, m: MachineLike | undefined) {
  const typeOk = !a.requiredCategory || !m?.category || a.requiredCategory === m.category;
  const diameterOk = a.requiredDiameter == null || m?.maxBarDiameter == null || a.requiredDiameter <= m.maxBarDiameter;
  return typeOk && diameterOk;
}

const dayKey = (d: TimeLike) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };

export function detectConflicts(
  assignments: AssignmentLike[],
  maintenance: MaintenanceLike[],
  machines: MachineLike[] = [],
  shifts: ShiftLike[] = [],
  extras: ConflictExtras = {},
): Conflict[] {
  const active = assignments.filter((a) => !a.isRemoved);
  const machine = (id: string) => machines.find((m) => m.id === id);
  const machineName = (id: string) => machine(id)?.name ?? id;
  const label = (a: AssignmentLike) => a.label ?? a.id;
  const person = (id: string) => extras.people?.find((p) => p.id === id)?.name ?? id;
  const ctx = { assignments: active, maintenance, machines, shifts };
  const conflicts: Conflict[] = [];

  // 1) BR-01: aynı makinede çakışan atamalar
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
        startTime: iso(start),
        endTime: iso(end),
        message: `${label(a)} and ${label(b)} are scheduled at the same time on ${machineName(a.machineId)} (${fmt(start)} – ${fmt(end)}).`,
        suggestions: suggestFor(toMove, ctx),
      });
    }
  }

  for (const a of active) {
    // 2) BR-02: bakım/arıza dönemiyle örtüşen atamalar
    for (const m of maintenance) {
      if (m.machineId !== a.machineId) continue;
      if (!overlaps(a.startTime, a.endTime, m.startTime, m.endTime)) continue;
      conflicts.push({
        id: `maintenance:${a.id}:${m.id}`,
        type: "MAINTENANCE",
        machineId: a.machineId,
        assignmentIds: [a.id],
        maintenanceId: m.id,
        startTime: iso(Math.max(t(a.startTime), t(m.startTime))),
        endTime: iso(Math.min(t(a.endTime), t(m.endTime))),
        message: `${label(a)} overlaps a maintenance period of ${machineName(a.machineId)} (${fmt(t(m.startTime))} – ${fmt(t(m.endTime))}${m.description ? `: ${m.description}` : ""}).`,
        suggestions: suggestFor(a, ctx),
      });
    }

    // 3) BR-03: vardiya sınırı
    if (!fitsShift(a.startTime, a.endTime, shifts)) {
      const holder = staffedOnly(shifts).find((s) => t(s.startTime) <= t(a.startTime) && t(a.startTime) < t(s.endTime));
      conflicts.push({
        id: `shift:${a.id}`,
        type: "SHIFT",
        machineId: a.machineId,
        assignmentIds: [a.id],
        startTime: iso(t(a.startTime)),
        endTime: iso(t(a.endTime)),
        message: holder
          ? `${label(a)} (${fmt(t(a.startTime))} – ${fmt(t(a.endTime))}) runs past the end of ${holder.name ?? "the shift"} (${fmt(t(holder.endTime))}).`
          : `${label(a)} (${fmt(t(a.startTime))} – ${fmt(t(a.endTime))}) is not within a staffed shift.`,
        suggestions: suggestFor(a, ctx),
      });
    }

    // 4) FR-03: makine tipi uyumu
    const m = machine(a.machineId);
    if (!machineFits(a, m)) {
      conflicts.push({
        id: `type:${a.id}`,
        type: "MACHINE_TYPE",
        machineId: a.machineId,
        assignmentIds: [a.id],
        startTime: iso(t(a.startTime)),
        endTime: iso(t(a.endTime)),
        message: a.requiredCategory && m?.category && a.requiredCategory !== m.category
          ? `${label(a)} requires a ${a.requiredCategory} machine, but ${machineName(a.machineId)} is ${m.category}.`
          : `${label(a)} needs Ø${a.requiredDiameter} mm bar stock, ${machineName(a.machineId)} takes at most Ø${m?.maxBarDiameter} mm.`,
        suggestions: suggestFor(a, ctx),
      });
    }

    // 5) Operasyon sırası: öncül iş bu çizelgede planlıysa, bu iş onun son parçası bitmeden başlayamaz
    if (a.predecessorWorkOrderId) {
      const pred = active.filter((x) => x.workOrderId === a.predecessorWorkOrderId);
      const predEnd = pred.length ? Math.max(...pred.map((x) => t(x.endTime))) : null;
      if (predEnd != null && t(a.startTime) < predEnd) {
        conflicts.push({
          id: `sequence:${a.id}`,
          type: "SEQUENCE",
          machineId: a.machineId,
          assignmentIds: [a.id],
          startTime: iso(t(a.startTime)),
          endTime: iso(predEnd),
          message: `${label(a)} starts before the previous operation (${label(pred[0])}) finishes at ${fmt(predEnd)}.`,
          suggestions: [],
        });
      }
    }

    if (a.operatorIds) {
      // 6) Eksik operatör
      const need = m?.operatorsRequired ?? 1;
      if (a.operatorIds.length < need) {
        conflicts.push({
          id: `staff:${a.id}`,
          type: "STAFF",
          machineId: a.machineId,
          assignmentIds: [a.id],
          startTime: iso(t(a.startTime)),
          endTime: iso(t(a.endTime)),
          message: `${machineName(a.machineId)} needs ${need} operator(s), ${label(a)} has ${a.operatorIds.length}.`,
          suggestions: [],
        });
      }
      // 7) İzinli operatör
      for (const u of a.operatorIds) {
        if ((extras.absences ?? []).some((x) => x.userId === u && dayKey(x.date) === dayKey(a.startTime))) {
          conflicts.push({
            id: `absence:${a.id}:${u}`,
            type: "ABSENCE",
            machineId: a.machineId,
            assignmentIds: [a.id],
            startTime: iso(t(a.startTime)),
            endTime: iso(t(a.endTime)),
            message: `${person(u)} is absent that day and cannot work on ${label(a)}.`,
            suggestions: [],
          });
        }
        // 7b) Deactivated employee still on a job that is not finished
        if ((extras.inactiveIds ?? []).includes(u) && t(a.endTime) > t(extras.now ?? Date.now())) {
          conflicts.push({
            id: `inactive:${a.id}:${u}`,
            type: "INACTIVE",
            machineId: a.machineId,
            assignmentIds: [a.id],
            startTime: iso(t(a.startTime)),
            endTime: iso(t(a.endTime)),
            message: `${person(u)} is no longer employed but is still planned on ${label(a)}. Move the job or give it to someone else.`,
            suggestions: [],
          });
        }
      }
    }
  }

  // 7c) Deactivated setter still on a job that is not finished
  for (const a of active) {
    const u = a.setupById;
    if (u && !(a.operatorIds ?? []).includes(u) && (extras.inactiveIds ?? []).includes(u) && t(a.endTime) > t(extras.now ?? Date.now())) {
      conflicts.push({
        id: `inactive:${a.id}:${u}`,
        type: "INACTIVE",
        machineId: a.machineId,
        assignmentIds: [a.id],
        startTime: iso(t(a.startTime)),
        endTime: iso(t(a.endTime)),
        message: `${person(u)} is no longer employed but is still planned as setter on ${label(a)}. Move the job or give it to someone else.`,
        suggestions: [],
      });
    }
  }

  // 8) Aynı operatör aynı anda iki farklı makinede
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i], b = active[j];
      if (a.machineId === b.machineId || !a.operatorIds || !b.operatorIds) continue;
      if (!overlaps(a.startTime, a.endTime, b.startTime, b.endTime)) continue;
      for (const u of a.operatorIds.filter((x) => b.operatorIds!.includes(x))) {
        conflicts.push({
          id: `operator:${a.id}:${b.id}:${u}`,
          type: "OPERATOR",
          machineId: b.machineId,
          assignmentIds: [a.id, b.id],
          startTime: iso(Math.max(t(a.startTime), t(b.startTime))),
          endTime: iso(Math.min(t(a.endTime), t(b.endTime))),
          message: `${person(u)} is scheduled on ${machineName(a.machineId)} (${label(a)}) and ${machineName(b.machineId)} (${label(b)}) at the same time.`,
          suggestions: [],
        });
      }
    }
  }

  return conflicts;
}

/** Bir makinede, verilen andan sonra süre kadar boş olan ilk başlangıcı bulur (vardiya dikkate alınmaz). */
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

/**
 * Makinede hem boş hem de tek bir personelli vardiyaya sığan ilk başlangıcı bulur.
 * Uygun yer yoksa null döner.
 */
export function findNextValidSlot(
  machineId: string,
  from: number,
  durationMs: number,
  assignments: AssignmentLike[],
  maintenance: MaintenanceLike[],
  shifts: ShiftLike[],
  excludeId?: string,
): number | null {
  const staffed = staffedOnly(shifts).sort((x, y) => t(x.startTime) - t(y.startTime));
  let cursor = from;
  for (let guard = 0; guard < 500; guard++) {
    const start = findNextFreeSlot(machineId, cursor, durationMs, assignments, maintenance, excludeId);
    if (!shifts.length || fitsShift(start, start + durationMs, staffed)) return start;
    // İşi taşıyabilecek bir sonraki vardiyanın başına geç
    const next = staffed.find((s) => t(s.endTime) > start && t(s.endTime) - Math.max(t(s.startTime), start) >= durationMs);
    if (!next) return null;
    cursor = Math.max(t(next.startTime), start + 1);
  }
  return null;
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
  ctx: { assignments: AssignmentLike[]; maintenance: MaintenanceLike[]; machines: MachineLike[]; shifts: ShiftLike[] },
): Suggestion[] {
  const { assignments, maintenance, machines, shifts } = ctx;
  const start = t(a.startTime);
  const dur = t(a.endTime) - start;
  const suggestions: Suggestion[] = [];
  const name = (id: string) => machines.find((m) => m.id === id)?.name ?? id;
  const label = a.label ?? a.id;
  const current = machines.find((m) => m.id === a.machineId);

  // Aynı saatte boş, uygun tipte başka bir makine (vardiyaya da sığıyorsa)
  if (fitsShift(start, start + dur, shifts)) {
    for (const m of machines) {
      if (m.id === a.machineId || m.isActive === false || !machineFits(a, m)) continue;
      if (isSlotFree(m.id, start, start + dur, assignments, maintenance, a.id)) {
        suggestions.push({
          assignmentId: a.id, machineId: m.id, startTime: iso(start), endTime: iso(start + dur),
          text: `Move ${label} to ${name(m.id)} at the same time`,
        });
        break;
      }
    }
  }

  // Aynı (uygunsa) makinede, vardiyaya sığan bir sonraki boş zaman
  const target = machineFits(a, current) ? a.machineId : machines.find((m) => m.isActive !== false && machineFits(a, m))?.id;
  if (target) {
    const next = findNextValidSlot(target, start, dur, assignments, maintenance, shifts, a.id);
    if (next != null) {
      suggestions.push({
        assignmentId: a.id, machineId: target, startTime: iso(next), endTime: iso(next + dur),
        text: `Postpone ${label} on ${name(target)} to ${fmt(next)}`,
      });
    }
  }
  return suggestions;
}
