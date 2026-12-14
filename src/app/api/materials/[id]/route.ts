import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { audit } from "@/lib/audit";

const update = z.object({ quantity: z.coerce.number().min(0, "Quantity cannot be negative"), minQuantity: z.coerce.number().min(0).optional() });

/** Stok miktarını günceller (sayım veya mal kabul). */
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["PLANNER", "ADMIN"]); if (r.response) return r.response;
  const parsed = update.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  try {
    const s = await prisma.materialStock.update({ where: { id: params.id }, data: parsed.data });
    await audit(r.user.id, "STOCK_UPDATE", "MaterialStock", s.id, parsed.data);
    return NextResponse.json(s);
  } catch { return jsonError("Stock item not found", 404); }
}
