import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  return NextResponse.json(await prisma.maintenancePeriod.findMany({ where: { machineId: params.id }, orderBy: { startTime: "asc" } }));
}

export async function POST(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  const s = new Date(b.startTime), e = new Date(b.endTime);
  if (isNaN(+s) || isNaN(+e) || e <= s) return jsonError("Geçerli başlangıç/bitiş zamanı girin");
  return NextResponse.json(await prisma.maintenancePeriod.create({ data: { machineId: params.id, startTime: s, endTime: e, description: b.description || "Bakım" } }), { status: 201 });
}
