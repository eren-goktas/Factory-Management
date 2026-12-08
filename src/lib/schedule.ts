import { prisma } from "@/lib/prisma";
import { detectConflicts } from "@/lib/conflicts";

export async function getScheduleConflicts(scheduleId: string) {
  const [assignments, machines, maintenance] = await Promise.all([
    prisma.assignment.findMany({ where: { scheduleId }, include: { workOrder: true } }),
    prisma.machine.findMany(),
    prisma.maintenancePeriod.findMany(),
  ]);
  return detectConflicts(
    assignments.map((a) => ({ ...a, label: a.workOrder.code })),
    maintenance,
    machines,
  );
}
