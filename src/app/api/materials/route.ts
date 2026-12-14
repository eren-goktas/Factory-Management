import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { audit } from "@/lib/audit";
import { stockInput } from "@/lib/parts";

/** Hammadde stokları. */
export async function GET() {
  const r = await requireUser(["PLANNER", "MANAGER", "SUPERVISOR", "ADMIN"]); if (r.response) return r.response;
  return NextResponse.json(await prisma.materialStock.findMany({ orderBy: { code: "asc" }, include: { parts: { select: { code: true } } } }));
}

export async function POST(req: Request) {
  const r = await requireUser(["PLANNER", "ADMIN"]); if (r.response) return r.response;
  const parsed = stockInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  if (await prisma.materialStock.findUnique({ where: { code: parsed.data.code } })) return jsonError("A stock item with this code already exists", 409);
  const s = await prisma.materialStock.create({ data: parsed.data });
  await audit(r.user.id, "STOCK_CREATE", "MaterialStock", s.id, parsed.data);
  return NextResponse.json(s, { status: 201 });
}
