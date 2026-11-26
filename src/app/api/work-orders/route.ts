import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { PRIORITIES } from "@/lib/constants";
import { audit } from "@/lib/audit";

export async function GET() {
  const r = await requireUser(); if (r.response) return r.response;
  const where = r.user.role === "WORKER" ? { workerId: r.user.id } : {};
  return NextResponse.json(await prisma.workOrder.findMany({ where, include: { machine: true, worker: { select: { id: true, name: true } } }, orderBy: { createdAt: "desc" } }));
}

export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  const dur = Number(b.durationHours);
  if (!b.code || !b.description || !(dur > 0)) return jsonError("Kod, açıklama ve pozitif süre zorunludur");
  if (b.priority && !PRIORITIES.includes(b.priority)) return jsonError("Geçersiz öncelik");
  try {
    const wo = await prisma.workOrder.create({ data: { code: b.code, description: b.description, durationHours: Math.round(dur), priority: b.priority ?? "MEDIUM", machineId: b.machineId || null, workerId: b.workerId || null } });
    await audit(r.user.id, "WORK_ORDER_CREATE", "WorkOrder", wo.id);
    return NextResponse.json(wo, { status: 201 });
  } catch { return jsonError("Bu kodla iş emri zaten var", 409); }
}
