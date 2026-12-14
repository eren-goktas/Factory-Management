import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { PROGRESS_ROLES, WORK_ORDER_STATUSES, type WorkOrderStatus } from "@/lib/roles-and-statuses";
import { emptyToUndefined, workOrderInput } from "@/lib/work-orders";
import { audit } from "@/lib/audit";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const wo = await prisma.workOrder.findUnique({ where: { id: params.id }, include: { machine: true, assignments: true } });
  if (!wo || (r.user.role === "WORKER" && wo.workerId !== r.user.id)) return jsonError("Work order not found", 404);
  return NextResponse.json(wo);
}

/**
 * Planlamacı/Admin tüm alanları düzenler. Vardiya şefi yalnızca ilerleme durumunu günceller (FR-08).
 */
export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(PROGRESS_ROLES); if (r.response) return r.response;
  const b = emptyToUndefined(await req.json().catch(() => ({})));
  const status = b.status as string | undefined;
  if (status !== undefined && !WORK_ORDER_STATUSES.includes(status as WorkOrderStatus)) return jsonError("Invalid status");
  const current = await prisma.workOrder.findUnique({ where: { id: params.id } });
  if (!current) return jsonError("Work order not found", 404);
  const statusData = status ? { status, completedAt: status === "COMPLETED" ? new Date() : null } : {};

  let data: Record<string, unknown>;
  if (r.user.role === "SUPERVISOR") {
    if (!status) return jsonError("Status is required");
    data = statusData;
  } else {
    const parsed = workOrderInput.partial().safeParse(b);
    if (!parsed.success) return zodError(parsed.error);
    data = { ...parsed.data, ...statusData };
    if (parsed.data.code && parsed.data.code !== current.code && (await prisma.workOrder.findUnique({ where: { code: parsed.data.code } })))
      return jsonError("A work order with this code already exists", 409);
  }
  const wo = await prisma.workOrder.update({ where: { id: current.id }, data });
  await audit(r.user.id, "WORK_ORDER_UPDATE", "WorkOrder", wo.id, { status: status ?? undefined });
  return NextResponse.json(wo);
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  try { await prisma.workOrder.delete({ where: { id: params.id } }); return NextResponse.json({ ok: true }); }
  catch { return jsonError("Work order could not be deleted", 404); }
}
