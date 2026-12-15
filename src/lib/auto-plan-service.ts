import { prisma } from "@/lib/database";
import { autoPlan, type PlanInput, type PlanResult } from "@/lib/planning-engine";
import { addDays, dayStart, MINUTE_MS, type LunchGroup } from "@/lib/shift-calendar";
import { PLANNING_HORIZON_DAYS } from "@/lib/roles-and-statuses";

/** Otomatik planlama ufku (gün). BR-04'teki 31 günlük sınırın içinde kalır. */
export const AUTO_PLAN_DAYS = 14;

/**
 * Çizelgeyi otomatik planlar: açık üretim iş emirlerini (rota sırası, usta ayarı, çevrim süresi, makine verimi,
 * ekip ve devamsızlık, molalar, bakım) dikkate alarak makinelere yerleştirir ve tek transaction içinde yazar.
 * Çizelgenin önceki (hiç onaylanmamış) atamaları silinir; onaylı plandan gelenler ✖ olarak işaretlenir.
 */
/**
 * Planlayıcının girdisini veritabanından kurar: makineler, aktif atölye personeli, izinler, bakımlar ve açık üretim işleri.
 * Otomatik planlama ve sipariş yapılabilirlik kontrolü (feasibility) aynı girdiyi kullanır.
 */
export async function loadPlanInput(startDay: number, days: number, now: number): Promise<PlanInput> {
  const horizonEnd = addDays(startDay, days);

  const [machines, workers, absences, blocked, workOrders, covered] = await Promise.all([
    prisma.machine.findMany({ orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { position: { in: ["USTA", "OPERATOR", "CIRAK"] }, isActive: true }, orderBy: { name: "asc" } }),
    prisma.absence.findMany({ where: { date: { gte: new Date(startDay), lt: new Date(horizonEnd) } } }),
    prisma.maintenancePeriod.findMany({ where: { scheduleId: null, endTime: { gt: new Date(startDay) }, startTime: { lt: new Date(horizonEnd) } } }),
    prisma.workOrder.findMany({
      where: { type: "PRODUCTION", status: { not: "COMPLETED" }, approvalStatus: { not: "REJECTED" } },
      include: { part: { select: { barDiameter: true } } },
    }),
    approvedCoverage(startDay, now),
  ]);

  const jobs = workOrders
    .map((w) => {
      const ahead = covered.get(w.id) ?? NO_COVER;
      const qty = w.quantity != null && w.cycleSeconds ? Math.max(0, w.quantity - (w.producedQty - w.scrapQty) - ahead.quantity) : null;
      return {
        id: w.id, code: w.code, priority: w.priority, dueDate: w.dueDate ? +w.dueDate : null, category: w.machineCategory,
        barDiameter: w.part?.barDiameter ?? null, partId: w.partId,
        remainingQty: qty,
        cycleSeconds: w.cycleSeconds, setupMinutes: w.producedQty > 0 ? 0 : w.setupMinutes ?? 0,
        durationMinutes: Math.max(0, w.durationHours * 60 - ahead.minutes), predecessorId: w.predecessorId,
      };
    })
    .filter((j) => (j.remainingQty == null ? j.durationMinutes > 0 : j.remainingQty > 0));

  return {
    startDay, notBefore: Math.max(now, startDay), days,
    machines: machines.map((m) => ({ ...m })),
    workers: workers.map((w) => ({ id: w.id, name: w.name, position: w.position, skills: w.skills.split(","), lunchGroup: (w.lunchGroup === "B" ? "B" : "A") as LunchGroup })),
    absences: new Set(absences.map((a) => `${a.userId}:${dayStart(+a.date)}`)),
    blocked: blocked.map((b) => ({ machineId: b.machineId, start: +b.startTime, end: +b.endTime })),
    jobs,
  };
}

/**
 * What the active approved plan still produces for one job between now and the draft's first day.
 * A draft for a later week plans only the rest: a long job that the approved week covers in part
 * (for example 560 of 3000 pieces) keeps its remaining pieces. Work in the past is not counted:
 * if it was not reported as produced, it is planned again.
 */
export type Coverage = { quantity: number; minutes: number };
const NO_COVER: Coverage = { quantity: 0, minutes: 0 };

/** coveredAhead for every work order the active approved plan still works on before `startDay` (empty for the current week). */
export async function approvedCoverage(startDay: number, now: number, workOrderId?: string): Promise<Map<string, Coverage>> {
  if (startDay <= now) return new Map();
  const chunks = await prisma.assignment.findMany({
    where: { isRemoved: false, schedule: { status: "APPROVED" }, endTime: { gt: new Date(now) }, startTime: { lt: new Date(startDay) }, ...(workOrderId ? { workOrderId } : {}) },
    select: { workOrderId: true, startTime: true, endTime: true, setupMinutes: true, quantity: true },
  });
  const ids = Array.from(new Set(chunks.map((c) => c.workOrderId)));
  return new Map(ids.map((id) => [id, coveredAhead(chunks.filter((c) => c.workOrderId === id), now, startDay)]));
}

export function coveredAhead(chunks: { startTime: Date; endTime: Date; setupMinutes: number; quantity: number | null }[], now: number, startDay: number): Coverage {
  let quantity = 0, minutes = 0;
  for (const c of chunks) {
    const s = +c.startTime, e = Math.min(+c.endTime, startDay);
    const from = Math.max(s, now);
    if (e <= from || e <= s) continue;
    const share = (e - from) / (+c.endTime - s);
    quantity += Math.round((c.quantity ?? 0) * share);
    minutes += Math.max(0, (e - from) / MINUTE_MS - (from === s ? c.setupMinutes : 0));
  }
  return { quantity, minutes };
}

/** Şimdiki zaman, 15 dakikaya yukarı yuvarlanmış (geçmiş saatlere iş konmaz). */
export const roundedNow = () => Math.ceil(Date.now() / (15 * MINUTE_MS)) * 15 * MINUTE_MS;

export async function runAutoPlan(scheduleId: string, opts: { notBefore?: Date; days?: number } = {}): Promise<PlanResult> {
  const schedule = await prisma.schedule.findUniqueOrThrow({ where: { id: scheduleId } });
  const startDay = dayStart(+schedule.weekStart);
  const days = Math.min(opts.days ?? AUTO_PLAN_DAYS, PLANNING_HORIZON_DAYS);
  const now = opts.notBefore ? +opts.notBefore : roundedNow();
  const result = autoPlan(await loadPlanInput(startDay, days, now));

  await prisma.$transaction(async (tx) => {
    await tx.assignment.deleteMany({ where: { scheduleId, lastApprovedStartTime: null } });
    await tx.assignment.updateMany({ where: { scheduleId }, data: { isRemoved: true } });
    await tx.maintenancePeriod.deleteMany({ where: { scheduleId } });
    await tx.crewDay.deleteMany({ where: { scheduleId } });
    for (const c of result.chunks) {
      await tx.assignment.create({
        data: {
          scheduleId, workOrderId: c.workOrderId, machineId: c.machineId, startTime: new Date(c.start), endTime: new Date(c.end),
          setupMinutes: c.setupMinutes, setupById: c.setupById, quantity: c.quantity, isNew: true,
          operators: { create: c.operatorIds.map((userId) => ({ userId })) },
        },
      });
    }
    if (result.maintenance.length) {
      await tx.maintenancePeriod.createMany({
        data: result.maintenance.map((m) => ({ scheduleId, machineId: m.machineId, startTime: new Date(m.start), endTime: new Date(m.end), type: m.type, description: m.description })),
      });
    }
    if (result.crew.length) {
      await tx.crewDay.createMany({ data: result.crew.map((c) => ({ scheduleId, date: new Date(c.day), userId: c.userId, machineId: c.machineId, lunchGroup: c.lunchGroup })) });
    }
  }, { timeout: 60_000 });
  return result;
}
