import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { emptyToUndefined, workOrderInput } from "@/lib/work-orders";
import { audit } from "@/lib/audit";

export async function GET() {
  const r = await requireUser(); if (r.response) return r.response;
  const where = r.user.role === "WORKER" ? { workerId: r.user.id } : {};
  return NextResponse.json(await prisma.workOrder.findMany({ where, include: { machine: true, worker: { select: { id: true, name: true } }, steps: { select: { isDone: true, durationMinutes: true } } }, orderBy: { createdAt: "desc" } }));
}

/** FR-01: geçerli iş emri "Planlanmadı" (PENDING) olarak kuyruğa girer; eksik/geçersiz alanlar açıklamayla reddedilir. */
export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const parsed = workOrderInput.safeParse(emptyToUndefined(await req.json().catch(() => ({}))));
  if (!parsed.success) return zodError(parsed.error);
  if (await prisma.workOrder.findUnique({ where: { code: parsed.data.code } })) return jsonError("A work order with this code already exists", 409);
  const wo = await prisma.workOrder.create({ data: { ...parsed.data, priority: parsed.data.priority ?? "MEDIUM", status: "PENDING" } });
  await audit(r.user.id, "WORK_ORDER_CREATE", "WorkOrder", wo.id);
  return NextResponse.json(wo, { status: 201 });
}
