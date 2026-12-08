import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { EDITABLE_SCHEDULE_STATUSES, type ScheduleStatus } from "@/lib/constants";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id }, include: { creator: { select: { name: true } }, approver: { select: { name: true } }, assignments: { include: { workOrder: true, machine: true } } } });
  if (!s || (["SUPERVISOR", "WORKER"].includes(r.user.role) && s.status !== "APPROVED")) return jsonError("Çizelge bulunamadı", 404);
  return NextResponse.json(s);
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Çizelge bulunamadı", 404);
  if (!EDITABLE_SCHEDULE_STATUSES.includes(s.status as ScheduleStatus)) return jsonError("Bu çizelge düzenlenemez", 409);
  const b = await req.json().catch(() => ({}));
  return NextResponse.json(await prisma.schedule.update({ where: { id: params.id }, data: { notes: b.notes, weekStart: b.weekStart ? new Date(b.weekStart) : undefined } }));
}
