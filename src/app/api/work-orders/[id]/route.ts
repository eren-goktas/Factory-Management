import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { WORK_ORDER_STATUSES, PRIORITIES } from "@/lib/constants";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const wo = await prisma.workOrder.findUnique({ where: { id: params.id }, include: { machine: true, assignments: true } });
  if (!wo || (r.user.role === "WORKER" && wo.workerId !== r.user.id)) return jsonError("İş emri bulunamadı", 404);
  return NextResponse.json(wo);
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER", "SUPERVISOR"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (b.status && !WORK_ORDER_STATUSES.includes(b.status)) return jsonError("Geçersiz durum");
  if (b.priority && !PRIORITIES.includes(b.priority)) return jsonError("Geçersiz öncelik");
  const data: Record<string, unknown> = {};
  const keys = r.user.role === "SUPERVISOR" ? ["status"] : ["code", "description", "durationHours", "status", "priority", "machineId", "workerId"];
  for (const k of keys) if (b[k] !== undefined) data[k] = k === "durationHours" ? Number(b[k]) : b[k];
  try { return NextResponse.json(await prisma.workOrder.update({ where: { id: params.id }, data })); }
  catch { return jsonError("İş emri güncellenemedi", 404); }
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  try { await prisma.workOrder.delete({ where: { id: params.id } }); return NextResponse.json({ ok: true }); }
  catch { return jsonError("İş emri silinemedi", 404); }
}
