import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { isEditableSchedule } from "@/lib/roles-and-statuses";
import { estimateDurationMs, loadVisibleSchedule, pickOperators, validateAssignmentInput } from "@/lib/schedule-service";
import { formatHours, HOUR_MS } from "@/lib/date-format";
import { neededHours, piecesForPart, placedMs } from "@/lib/job-split";
import { approvedCoverage, roundedNow } from "@/lib/auto-plan-service";
import { dayStart } from "@/lib/shift-calendar";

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
  const [wo, parts] = await Promise.all([
    prisma.workOrder.findUnique({ where: { id: b.workOrderId } }),
    prisma.assignment.findMany({ where: { scheduleId: s.id, workOrderId: b.workOrderId, isRemoved: false } }),
  ]);
  if (!wo) return jsonError("Work order not found");
  if (wo.status === "COMPLETED") return jsonError("A completed work order cannot be scheduled", 409);
  // A long job can be placed in parts; it is "fully scheduled" once its hours are all placed
  const covered = (await approvedCoverage(dayStart(+s.weekStart), roundedNow(), wo.id)).get(wo.id);
  const leftMs = neededHours(wo, covered) * HOUR_MS - placedMs(parts);
  if (parts.length && leftMs < 3 * 60_000) return jsonError(`${wo.code} is already fully scheduled in this schedule`, 409);
  const machine = await prisma.machine.findUnique({ where: { id: b.machineId } });
  if (!machine) return jsonError("Machine not found");
  const start = new Date(b.startTime);
  let end: Date;
  if (b.hours != null) {
    const ms = Number(b.hours) * HOUR_MS;
    if (!(ms > 0)) return jsonError("Hours must be more than 0");
    if (ms > leftMs + 60_000) return jsonError(`Only ${formatHours(leftMs / HOUR_MS)} of ${wo.code} are left to schedule`);
    end = new Date(+start + ms);
  } else end = b.endTime ? new Date(b.endTime) : new Date(+start + (parts.length ? leftMs : estimateDurationMs(wo, machine)));
  const invalid = await validateAssignmentInput({ machineId: b.machineId, startTime: start, endTime: end }, s.weekStart);
  if (invalid) return jsonError(invalid);

  // Chosen people ("give the rest to someone else"), otherwise the machine's crew of that day
  let operatorIds: string[];
  if (Array.isArray(b.operatorIds) && b.operatorIds.length) {
    const ids = b.operatorIds.filter((x: unknown): x is string => typeof x === "string");
    const ok = await prisma.user.count({ where: { id: { in: ids }, isActive: true, position: { in: ["OPERATOR", "CIRAK", "USTA"] } } });
    if (ok !== ids.length) return jsonError("Choose active shop-floor staff as operators");
    operatorIds = ids;
  } else operatorIds = await pickOperators(prisma, s.id, machine, start, end);

  const piecesLeft = wo.quantity == null ? null
    : Math.max(0, wo.quantity - (wo.producedQty - wo.scrapQty) - (covered?.quantity ?? 0) - parts.reduce((n, p) => n + (p.quantity ?? 0), 0));
  const a = await prisma.assignment.create({
    data: {
      scheduleId: s.id, workOrderId: wo.id, machineId: b.machineId, startTime: start, endTime: end, isNew: true,
      // Setter setup only before the first part
      setupMinutes: parts.length || wo.producedQty > 0 ? 0 : wo.setupMinutes ?? 0,
      quantity: piecesLeft == null ? null : parts.length || b.hours != null ? piecesForPart(piecesLeft, +end - +start, leftMs) : wo.quantity,
      operators: { create: operatorIds.map((userId) => ({ userId })) },
    },
  });
  return NextResponse.json(a, { status: 201 });
}
