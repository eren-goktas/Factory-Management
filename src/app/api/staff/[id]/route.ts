import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { notifyRole } from "@/lib/technician-assignment";
import { audit } from "@/lib/audit";
import { STAFF_MANAGER_ROLES } from "@/lib/roles-and-statuses";

type P = { params: { id: string } };

/**
 * UC-10 (çıkarma): geçmişi olmayan çalışan silinir; atama/iş geçmişi olan çalışan pasif yapılır (kayıtlar korunur,
 * giriş yapamaz, planlanmaz). Onaylı plandaki gelecek atamaları varsa planlamacılara yeniden planlama bildirimi gider.
 */
export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(STAFF_MANAGER_ROLES); if (r.response) return r.response;
  if (params.id === r.user.id) return jsonError("You cannot remove yourself");
  const u = await prisma.user.findUnique({
    where: { id: params.id },
    include: { _count: { select: { operatedAssignments: true, setups: true, workOrders: true, approvalEvents: true } } },
  });
  if (!u || !u.position) return jsonError("Employee not found", 404);
  const history = u._count.operatedAssignments + u._count.setups + u._count.workOrders + u._count.approvalEvents;
  const now = new Date();
  const future = await prisma.assignment.findMany({
    where: { isRemoved: false, endTime: { gt: now }, schedule: { status: { in: ["APPROVED", "DRAFT", "PENDING"] } }, OR: [{ operators: { some: { userId: u.id } } }, { setupById: u.id }] },
    select: { schedule: { select: { id: true, status: true } }, workOrder: { select: { code: true } } },
  });
  if (!history) {
    await prisma.user.delete({ where: { id: u.id } });
    await audit(r.user.id, "STAFF_DELETE", "User", u.id, { name: u.name });
    return NextResponse.json({ mode: "deleted", affected: 0 });
  }
  await prisma.user.update({ where: { id: u.id }, data: { isActive: false } });
  await audit(r.user.id, "STAFF_DEACTIVATE", "User", u.id, { name: u.name, futureAssignments: future.length });
  if (future.length) {
    const codes = Array.from(new Set(future.map((a) => a.workOrder.code))).slice(0, 8).join(", ");
    const target = future.find((a) => a.schedule.status === "APPROVED")?.schedule.id ?? future[0].schedule.id;
    await notifyRole("PLANNER", `${u.name} is no longer active; ${future.length} future assignment(s) need a new crew (${codes}). Run Auto-Plan on a draft.`, `/schedules/${target}`);
  }
  return NextResponse.json({ mode: "deactivated", affected: future.length });
}

/** Pasif çalışanı yeniden etkinleştirir. */
export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(STAFF_MANAGER_ROLES); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (b.isActive !== true) return jsonError("Only reactivation is supported here");
  try {
    const u = await prisma.user.update({ where: { id: params.id }, data: { isActive: true }, select: { id: true, name: true, isActive: true } });
    await audit(r.user.id, "STAFF_REACTIVATE", "User", u.id);
    return NextResponse.json(u);
  } catch { return jsonError("Employee not found", 404); }
}
