import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/database";
import { detectConflicts } from "@/lib/schedule-conflicts";
import { PLANNING_HORIZON_DAYS, seesApprovedOnly } from "@/lib/roles-and-statuses";
import { notifyRole } from "@/lib/technician-assignment";
import { jsonError, type SessionUser } from "@/lib/api-guard";
import { HOUR_MS } from "@/lib/date-format";

type Db = PrismaClient | Prisma.TransactionClient;
const DAY = 24 * HOUR_MS;

/** BR-06: tek aktif onaylı çizelge ve kaldırılmamış atamaları. Tüm okuyucular bunu kullanır. */
export function getActiveSchedule(db: Db = prisma) {
  return db.schedule.findFirst({
    where: { status: "APPROVED" }, orderBy: { approvedAt: "desc" },
    include: { assignments: { where: { isRemoved: false } } },
  });
}

/**
 * Çizelgeyi kullanıcının görme yetkisiyle yükler. Yalnızca onaylıyı gören roller için taslaklar 404 döner,
 * böylece taslağın varlığı da sızdırılmaz.
 */
export async function loadVisibleSchedule(id: string, user: SessionUser) {
  const schedule = await prisma.schedule.findUnique({ where: { id }, select: { id: true, status: true, weekStart: true } });
  if (!schedule || (seesApprovedOnly(user.role) && schedule.status !== "APPROVED")) return { response: jsonError("Schedule not found", 404) };
  return { schedule };
}

/** Bir çizelgeyi ilgilendiren bakım dönemleri: genel olanlar ve o çizelgenin otomatik planladıkları. */
export const maintenanceFor = (scheduleId: string) => ({ OR: [{ scheduleId: null }, { scheduleId }] });

/** Çizelgenin tüm çakışmalarını (makine, bakım, vardiya, makine tipi, sıra, operatör) hesaplar. Transaction içinde de çağrılabilir. */
export async function getScheduleConflicts(schedule: { id: string; weekStart: Date }, db: Db = prisma) {
  const from = new Date(+schedule.weekStart - DAY);
  const to = new Date(+schedule.weekStart + (PLANNING_HORIZON_DAYS + 1) * DAY);
  const [assignments, machines, maintenance, shifts, absences, people] = await Promise.all([
    db.assignment.findMany({
      where: { scheduleId: schedule.id },
      include: { workOrder: { select: { code: true, machineCategory: true, predecessorId: true, part: { select: { barDiameter: true } } } }, operators: { select: { userId: true } } },
    }),
    db.machine.findMany(),
    db.maintenancePeriod.findMany({ where: { endTime: { gt: from }, startTime: { lt: to }, ...maintenanceFor(schedule.id) } }),
    db.shift.findMany({ where: { endTime: { gt: from }, startTime: { lt: to } } }),
    db.absence.findMany({ where: { date: { gte: from, lt: to } } }),
    db.user.findMany({ where: { position: { not: "" } }, select: { id: true, name: true } }),
  ]);
  return detectConflicts(
    assignments.map((a) => ({
      ...a, label: a.workOrder.code, requiredCategory: a.workOrder.machineCategory, requiredDiameter: a.workOrder.part?.barDiameter ?? null,
      predecessorWorkOrderId: a.workOrder.predecessorId, operatorIds: a.operators.map((o) => o.userId),
    })),
    maintenance,
    machines,
    shifts,
    { absences, people },
  );
}

/**
 * Elle eklenen veya taşınan atama için operatör seçer: o gün o makineye planlanmış ekip varsa onu kullanır,
 * yoksa o gün gelen, makine tipine yetkin ve o saatte başka işte olmayan operatörleri seçer.
 */
export async function pickOperators(
  db: Db, scheduleId: string, machine: { id: string; category: string; operatorsRequired: number }, start: Date, end: Date, excludeAssignmentId?: string,
): Promise<string[]> {
  const day = new Date(start); day.setHours(0, 0, 0, 0);
  const crew = await db.crewDay.findMany({ where: { scheduleId, date: day, machineId: machine.id } });
  if (crew.length >= machine.operatorsRequired) return crew.slice(0, machine.operatorsRequired).map((c) => c.userId);
  const [workers, absent, busy] = await Promise.all([
    db.user.findMany({ where: { position: { in: ["OPERATOR", "CIRAK"] } } }),
    db.absence.findMany({ where: { date: day } }),
    db.assignmentOperator.findMany({
      where: { assignment: { scheduleId, isRemoved: false, id: { not: excludeAssignmentId }, startTime: { lt: end }, endTime: { gt: start } } },
    }),
  ]);
  const unavailable = new Set([...absent.map((a) => a.userId), ...busy.map((b) => b.userId)]);
  return workers
    .filter((w) => !unavailable.has(w.id) && w.skills.split(",").includes(machine.category))
    .sort((a, b) => (a.position === "OPERATOR" ? 0 : 1) - (b.position === "OPERATOR" ? 0 : 1) || a.skills.length - b.skills.length)
    .slice(0, machine.operatorsRequired)
    .map((w) => w.id);
}

/** İşin tahmini süresi (ms): çevrim süresi biliniyorsa ayar + kalan adet × çevrim ÷ verim, yoksa girilen süre. */
export function estimateDurationMs(
  wo: { durationHours: number; cycleSeconds: number | null; setupMinutes: number | null; quantity: number | null; producedQty: number; scrapQty: number },
  machine: { efficiency: number },
) {
  if (!wo.cycleSeconds || wo.quantity == null) return wo.durationHours * HOUR_MS;
  const remaining = Math.max(0, wo.quantity - (wo.producedQty - wo.scrapQty));
  return ((wo.setupMinutes ?? 0) * 60 + (remaining * wo.cycleSeconds) / Math.max(0.1, machine.efficiency)) * 1000;
}

export class ApprovalError extends Error {
  constructor(message: string, public status: number, public extra?: Record<string, unknown>) {
    super(message);
  }
}

/**
 * UC-02 / IF-01: çizelgeyi tek transaction içinde onaylar.
 * Çakışma kontrolü aynı transaction içinde yeniden yapılır (FR-07, NFR-03); başarısız olursa hiçbir şey değişmez.
 * BR-06: önceki aktif onaylı çizelge SUPERSEDED olur.
 */
export async function approveSchedule(scheduleId: string, approverId: string) {
  return prisma.$transaction(async (tx) => {
    const s = await tx.schedule.findUnique({ where: { id: scheduleId }, include: { assignments: { where: { isRemoved: false } } } });
    if (!s) throw new ApprovalError("Schedule not found", 404);
    if (s.status !== "PENDING") throw new ApprovalError("Only schedules pending approval can be approved", 409);
    const conflicts = await getScheduleConflicts(s, tx);
    if (conflicts.length) throw new ApprovalError("Cannot approve while conflicts exist", 409, { conflicts });

    // Bir iş birden çok güne bölünmüş olabilir: planlanan başlangıç ilk parçanın, bitiş son parçanın zamanıdır
    const span = new Map<string, { start: Date; end: Date; machineId: string }>();
    for (const a of s.assignments) {
      const cur = span.get(a.workOrderId);
      if (!cur) span.set(a.workOrderId, { start: a.startTime, end: a.endTime, machineId: a.machineId });
      else {
        if (a.startTime < cur.start) Object.assign(cur, { start: a.startTime, machineId: a.machineId });
        if (a.endTime > cur.end) cur.end = a.endTime;
      }
    }
    const [superseded] = await Promise.all([
      tx.schedule.updateMany({ where: { status: "APPROVED", id: { not: s.id } }, data: { status: "SUPERSEDED" } }),
      tx.assignment.deleteMany({ where: { scheduleId: s.id, isRemoved: true } }),
      ...s.assignments.map((a) => tx.assignment.update({
        where: { id: a.id },
        data: { isNew: false, isModified: false, lastApprovedStartTime: a.startTime, lastApprovedEndTime: a.endTime, lastApprovedMachineId: a.machineId },
      })),
      ...Array.from(span.entries()).map(([workOrderId, sp]) => tx.workOrder.updateMany({
        where: { id: workOrderId, status: { notIn: ["COMPLETED", "IN_PROGRESS"] } },
        data: { status: "SCHEDULED", machineId: sp.machineId, assignedAt: sp.start, plannedStart: sp.start, plannedEnd: sp.end },
      })),
    ]);
    const approved = await tx.schedule.update({ where: { id: s.id }, data: { status: "APPROVED", approvedBy: approverId, approvedAt: new Date() } });
    return { schedule: approved, supersededCount: superseded.count };
  });
}

/**
 * NFR-07 / BR-04: atama girdisini doğrular. Hata mesajı döner; geçerliyse null.
 */
export async function validateAssignmentInput(
  input: { machineId: string; startTime: Date; endTime: Date },
  weekStart: Date,
): Promise<string | null> {
  if (isNaN(+input.startTime) || isNaN(+input.endTime)) return "Enter a valid start and end time";
  if (+input.endTime <= +input.startTime) return "End time must be after the start time";
  const horizonEnd = +weekStart + PLANNING_HORIZON_DAYS * DAY;
  if (+input.startTime < +weekStart || +input.endTime > horizonEnd)
    return `Assignment must be within the ${PLANNING_HORIZON_DAYS}-day planning horizon from the schedule start (BR-04)`;
  const machine = await prisma.machine.findUnique({ where: { id: input.machineId } });
  if (!machine) return "Machine not found";
  if (!machine.isActive) return `${machine.name} is out of service; cannot assign`;
  return null;
}

/** FR-06: bir makinede verilen aralıkla örtüşen (kaldırılmamış) atamaları, geçerli (eski sürüm olmayan) çizelgelerde bulur. */
export async function findAffectedAssignments(machineId: string, startTime: Date, endTime: Date) {
  return prisma.assignment.findMany({
    where: { machineId, isRemoved: false, startTime: { lt: endTime }, endTime: { gt: startTime }, schedule: { status: { not: "SUPERSEDED" } } },
    include: { workOrder: { select: { code: true } }, schedule: { select: { id: true, status: true } } },
  });
}

/** FR-06: etkilenen atamaları bulur ve planlamacılara tek bildirim gönderir. Etkilenen atamaları döner. */
export async function notifyAffectedPlanners(machine: { id: string; name: string }, startTime: Date, endTime: Date, cause: string) {
  const affected = await findAffectedAssignments(machine.id, startTime, endTime);
  if (affected.length) {
    const codes = Array.from(new Set(affected.map((a) => a.workOrder.code))).join(", ");
    // Bağlantı: varsa aktif çizelge, yoksa ilk etkilenen çizelge
    const target = affected.find((a) => a.schedule.status === "APPROVED") ?? affected[0];
    await notifyRole("PLANNER", `${machine.name} ${cause} affects ${affected.length} assignment(s), please reschedule: ${codes}`, `/schedules/${target.schedule.id}`);
  }
  return affected;
}
