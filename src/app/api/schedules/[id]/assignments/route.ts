import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { EDITABLE_SCHEDULE_STATUSES, type ScheduleStatus } from "@/lib/constants";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const where = r.user.role === "WORKER" ? { scheduleId: params.id, workOrder: { workerId: r.user.id } } : { scheduleId: params.id };
  return NextResponse.json(await prisma.assignment.findMany({ where, include: { workOrder: true, machine: true }, orderBy: { startTime: "asc" } }));
}

export async function POST(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Çizelge bulunamadı", 404);
  if (!EDITABLE_SCHEDULE_STATUSES.includes(s.status as ScheduleStatus)) return jsonError("Bu çizelge düzenlenemez", 409);
  const b = await req.json().catch(() => ({}));
  const wo = await prisma.workOrder.findUnique({ where: { id: b.workOrderId } });
  const start = new Date(b.startTime);
  if (!wo || !b.machineId || isNaN(+start)) return jsonError("İş emri, makine ve başlangıç zamanı zorunludur");
  const end = b.endTime ? new Date(b.endTime) : new Date(+start + wo.durationHours * 3600_000);
  const a = await prisma.assignment.create({ data: { scheduleId: s.id, workOrderId: wo.id, machineId: b.machineId, startTime: start, endTime: end, isNew: true } });
  return NextResponse.json(a, { status: 201 });
}
