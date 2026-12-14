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

  const [machines, workers, absences, blocked, workOrders] = await Promise.all([
    prisma.machine.findMany({ orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { position: { in: ["USTA", "OPERATOR", "CIRAK"] }, isActive: true }, orderBy: { name: "asc" } }),
    prisma.absence.findMany({ where: { date: { gte: new Date(startDay), lt: new Date(horizonEnd) } } }),
    prisma.maintenancePeriod.findMany({ where: { scheduleId: null, endTime: { gt: new Date(startDay) }, startTime: { lt: new Date(horizonEnd) } } }),
    prisma.workOrder.findMany({
      where: { type: "PRODUCTION", status: { not: "COMPLETED" }, approvalStatus: { not: "REJECTED" } },
      include: { part: { select: { barDiameter: true } } },
    }),
  ]);

  const jobs = workOrders
    .filter((w) => !finishesBeforeDraft(w, startDay, now))
    .map((w) => ({
      id: w.id, code: w.code, priority: w.priority, dueDate: w.dueDate ? +w.dueDate : null, category: w.machineCategory,
      barDiameter: w.part?.barDiameter ?? null, partId: w.partId,
      remainingQty: w.quantity != null && w.cycleSeconds ? Math.max(0, w.quantity - (w.producedQty - w.scrapQty)) : null,
      cycleSeconds: w.cycleSeconds, setupMinutes: w.producedQty > 0 ? 0 : w.setupMinutes ?? 0,
      durationMinutes: w.durationHours * 60, predecessorId: w.predecessorId,
    }))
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
 * Onaylı planda bu çizelge başlamadan bitecek işler yeniden planlanmaz. Bitişi geçmişte kalan ama
 * tamamlanmamış işler ise (üretim girilmemiş, gecikmiş) bitmiş sayılmaz ve yeniden planlanır.
 */
export function finishesBeforeDraft(w: { status: string; plannedEnd: Date | null }, startDay: number, now: number) {
  return w.status === "SCHEDULED" && w.plannedEnd != null && +w.plannedEnd <= startDay && +w.plannedEnd > now;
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
