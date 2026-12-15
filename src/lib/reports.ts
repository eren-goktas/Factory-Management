/** FR-09 rapor hesapları. DB'den bağımsızdır; birim testleri tests/ altında. */

import { roundToMinute } from "@/lib/date-format";

type T = Date | string;
const ms = (d: T) => new Date(d).getTime();
const H = 3600_000;

/** [s, e) aralığının [from, to) penceresi içinde kalan süresi (ms). */
function clip(s: number, e: number, from: number, to: number) {
  return Math.max(0, Math.min(e, to) - Math.max(s, from));
}

export interface UtilizationRow { machineId: string; name: string; plannedHours: number; availableHours: number; percent: number }

/**
 * Makine kullanım oranı = penceredeki planlı iş saati / (personelli vardiya saati − bakım saati).
 * Vardiya tanımlı değilse pencerenin tamamı kullanılabilir sayılır.
 */
export function machineUtilization(
  machines: { id: string; name: string }[],
  assignments: { machineId: string; startTime: T; endTime: T; isRemoved?: boolean }[],
  maintenance: { machineId: string; startTime: T; endTime: T }[],
  shifts: { startTime: T; endTime: T; isStaffed?: boolean }[],
  from: T,
  to: T,
): UtilizationRow[] {
  const f = ms(from), t = ms(to);
  const staffed = shifts.filter((s) => s.isStaffed !== false);
  const shiftMs = staffed.length ? staffed.reduce((sum, s) => sum + clip(ms(s.startTime), ms(s.endTime), f, t), 0) : t - f;
  return machines.map((m) => {
    const planned = assignments.filter((a) => a.machineId === m.id && !a.isRemoved).reduce((sum, a) => sum + clip(ms(a.startTime), ms(a.endTime), f, t), 0);
    // Vardiya dışındaki bakımlar (ör. 19:00 sonrası) kullanılabilir süreden düşülmez
    const windows = staffed.length ? staffed.map((sh) => [Math.max(f, ms(sh.startTime)), Math.min(t, ms(sh.endTime))] as const) : [[f, t] as const];
    const down = maintenance.filter((x) => x.machineId === m.id)
      .reduce((sum, x) => sum + windows.reduce((w, [ws, we]) => w + clip(ms(x.startTime), ms(x.endTime), ws, we), 0), 0);
    const available = Math.max(0, shiftMs - down);
    return {
      machineId: m.id, name: m.name,
      plannedHours: roundToMinute(planned / H),
      availableHours: roundToMinute(available / H),
      percent: available ? Math.round((planned / available) * 100) : 0,
    };
  });
}

export type DelayReason = "OVERDUE" | "PLANNED_LATE" | "REPORTED";
export const DELAY_REASON_LABELS: Record<DelayReason, string> = {
  OVERDUE: "Past due date, not completed",
  PLANNED_LATE: "Planned finish is after the due date",
  REPORTED: "Shift supervisor reported a delay",
};

/** Geciken veya gecikecek iş emirlerini nedeniyle döner. */
export function delayedWorkOrders<W extends { id: string; status: string; dueDate: T | null; completedAt?: T | null }>(
  workOrders: W[],
  plannedEnd: Map<string, T>,
  now: T = new Date(),
): { workOrder: W; reason: DelayReason }[] {
  const out: { workOrder: W; reason: DelayReason }[] = [];
  for (const w of workOrders) {
    if (w.status === "COMPLETED") continue;
    if (w.status === "DELAYED") { out.push({ workOrder: w, reason: "REPORTED" }); continue; }
    if (!w.dueDate) continue;
    if (ms(w.dueDate) < ms(now)) { out.push({ workOrder: w, reason: "OVERDUE" }); continue; }
    const end = plannedEnd.get(w.id);
    if (end && ms(end) > ms(w.dueDate)) out.push({ workOrder: w, reason: "PLANNED_LATE" });
  }
  return out;
}

export interface ReliabilityRow { machineId: string; name: string; failures: number; downtimeHours: number; operatingHours: number; mtbfHours: number | null; mttrHours: number | null }

/**
 * Arıza geçmişi: pencere içindeki gerçek arızalar (planlayıcının tahmini arızaları hariç) üzerinden
 * MTBF = (çalışma saati − duruş) / arıza sayısı, MTTR = duruş / arıza sayısı. Arıza yoksa MTBF tanımsızdır.
 */
export function machineReliability(
  machines: { id: string; name: string }[],
  breakdowns: { machineId: string; startTime: Date; endTime: Date }[],
  from: Date, to: Date, hoursPerWorkday = 11,
): ReliabilityRow[] {
  let workdays = 0;
  for (let d = new Date(from); d < to; d = new Date(+d + 24 * 3600_000)) if (d.getDay() !== 0 && d.getDay() !== 6) workdays++;
  const operatingHours = workdays * hoursPerWorkday;
  return machines.map((m) => {
    const list = breakdowns.filter((b) => b.machineId === m.id && b.endTime > from && b.startTime < to);
    const downtime = list.reduce((s, b) => s + (Math.min(+b.endTime, +to) - Math.max(+b.startTime, +from)) / 3600_000, 0);
    return {
      machineId: m.id, name: m.name, failures: list.length, downtimeHours: roundToMinute(downtime), operatingHours,
      mtbfHours: list.length ? roundToMinute((operatingHours - downtime) / list.length) : null,
      mttrHours: list.length ? roundToMinute(downtime / list.length) : null,
    };
  });
}
