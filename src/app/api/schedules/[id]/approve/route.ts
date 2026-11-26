import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { getScheduleConflicts } from "@/lib/schedule";
import { audit } from "@/lib/audit";

export async function POST(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["MANAGER", "ADMIN"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id }, include: { assignments: true } });
  if (!s) return jsonError("Çizelge bulunamadı", 404);
  if (s.status !== "PENDING") return jsonError("Yalnızca onay bekleyen çizelgeler onaylanabilir", 409);
  const conflicts = await getScheduleConflicts(s.id);
  if (conflicts.length) return jsonError("Çakışma varken onaylanamaz", 409, { conflicts });
  // Onaylı planı yeni baz çizgi olarak kaydet; kaldırılanları sil
  await prisma.$transaction([
    prisma.assignment.deleteMany({ where: { scheduleId: s.id, isRemoved: true } }),
    ...s.assignments.filter((a) => !a.isRemoved).flatMap((a) => [
      prisma.assignment.update({ where: { id: a.id }, data: { isNew: false, isModified: false, lastApprovedStartTime: a.startTime, lastApprovedEndTime: a.endTime, lastApprovedMachineId: a.machineId } }),
      prisma.workOrder.update({ where: { id: a.workOrderId }, data: { status: "SCHEDULED", machineId: a.machineId, assignedAt: a.startTime } }),
    ]),
    prisma.schedule.update({ where: { id: s.id }, data: { status: "APPROVED", approvedBy: r.user.id, approvedAt: new Date() } }),
  ]);
  await audit(r.user.id, "SCHEDULE_APPROVE", "Schedule", s.id);
  return NextResponse.json(await prisma.schedule.findUnique({ where: { id: s.id } }));
}
