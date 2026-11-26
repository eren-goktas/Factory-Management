import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";

export async function GET() {
  const r = await requireUser(); if (r.response) return r.response;
  const where = ["SUPERVISOR", "WORKER"].includes(r.user.role) ? { status: "APPROVED" } : {};
  return NextResponse.json(await prisma.schedule.findMany({ where, include: { creator: { select: { name: true } }, _count: { select: { assignments: true } } }, orderBy: { weekStart: "desc" } }));
}

export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  const ws = new Date(b.weekStart);
  if (isNaN(+ws)) return jsonError("Geçerli hafta başlangıcı girin");
  const s = await prisma.schedule.create({ data: { weekStart: ws, notes: b.notes ?? null, createdBy: r.user.id } });
  await audit(r.user.id, "SCHEDULE_CREATE", "Schedule", s.id);
  return NextResponse.json(s, { status: 201 });
}
