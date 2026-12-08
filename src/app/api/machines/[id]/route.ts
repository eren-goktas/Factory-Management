import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const m = await prisma.machine.findUnique({ where: { id: params.id }, include: { maintenance: true } });
  return m ? NextResponse.json(m) : jsonError("Makine bulunamadı", 404);
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  try {
    return NextResponse.json(await prisma.machine.update({ where: { id: params.id }, data: { name: b.name, description: b.description, isActive: b.isActive } }));
  } catch { return jsonError("Makine güncellenemedi", 404); }
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  try { await prisma.machine.delete({ where: { id: params.id } }); return NextResponse.json({ ok: true }); }
  catch { return jsonError("Makine silinemedi", 404); }
}
