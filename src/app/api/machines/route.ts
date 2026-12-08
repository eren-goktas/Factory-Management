import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";

export async function GET() {
  const r = await requireUser(); if (r.response) return r.response;
  return NextResponse.json(await prisma.machine.findMany({ include: { maintenance: true }, orderBy: { name: "asc" } }));
}

export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (!b.name) return jsonError("Makine adı zorunludur");
  try {
    return NextResponse.json(await prisma.machine.create({ data: { name: b.name, description: b.description ?? null, isActive: b.isActive ?? true } }), { status: 201 });
  } catch { return jsonError("Bu isimde makine zaten var", 409); }
}
