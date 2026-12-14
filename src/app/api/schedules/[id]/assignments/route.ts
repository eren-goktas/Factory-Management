import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { isEditableSchedule } from "@/lib/roles-and-statuses";
import { estimateDurationMs, loadVisibleSchedule, pickOperators, validateAssignmentInput } from "@/lib/schedule-service";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const v = await loadVisibleSchedule(params.id, r.user); if (v.response) return v.response;
  // Operatör ve çırak yalnızca kendi atamalarını görür; usta tüm makinelere bakar
  const own = r.user.role === "WORKER" && r.user.position !== "USTA";
  const where = own ? { scheduleId: params.id, operators: { some: { userId: r.user.id } } } : { scheduleId: params.id };
  return NextResponse.json(await prisma.assignment.findMany({ where, include: { workOrder: true, machine: true, operators: { include: { user: { select: { id: true, name: true } } } } }, orderBy: { startTime: "asc" } }));
}

export async function POST(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Schedule not found", 404);
  if (!isEditableSchedule(s.status)) return jsonError("This schedule cannot be edited", 409);
  const b = await req.json().catch(() => ({}));
  if (typeof b.workOrderId !== "string" || typeof b.machineId !== "string") return jsonError("Work order, machine and start time are required");
  const [wo, existing] = await Promise.all([
    prisma.workOrder.findUnique({ where: { id: b.workOrderId } }),
    prisma.assignment.findFirst({ where: { scheduleId: s.id, workOrderId: b.workOrderId, isRemoved: false } }),
  ]);
  if (!wo) return jsonError("Work order not found");
  if (wo.status === "COMPLETED") return jsonError("A completed work order cannot be scheduled", 409);
  if (existing) return jsonError(`${wo.code} is already scheduled in this schedule`, 409);
  const machine = await prisma.machine.findUnique({ where: { id: b.machineId } });
  if (!machine) return jsonError("Machine not found");
  const start = new Date(b.startTime);
  const end = b.endTime ? new Date(b.endTime) : new Date(+start + estimateDurationMs(wo, machine));
  const invalid = await validateAssignmentInput({ machineId: b.machineId, startTime: start, endTime: end }, s.weekStart);
  if (invalid) return jsonError(invalid);
  const operatorIds = await pickOperators(prisma, s.id, machine, start, end);
  const a = await prisma.assignment.create({
    data: {
      scheduleId: s.id, workOrderId: wo.id, machineId: b.machineId, startTime: start, endTime: end, isNew: true,
      setupMinutes: wo.producedQty > 0 ? 0 : wo.setupMinutes ?? 0, quantity: wo.quantity,
      operators: { create: operatorIds.map((userId) => ({ userId })) },
    },
  });
  return NextResponse.json(a, { status: 201 });
}
