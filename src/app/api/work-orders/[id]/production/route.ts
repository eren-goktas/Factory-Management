import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { canReportProduction } from "@/lib/roles-and-statuses";
import { audit } from "@/lib/audit";

const productionInput = z.object({
  producedQty: z.coerce.number().int().min(0, "Produced quantity cannot be negative"),
  scrapQty: z.coerce.number().int().min(0, "Scrap cannot be negative").default(0),
}).refine((d) => d.scrapQty <= d.producedQty, { message: "Scrap cannot exceed the produced quantity" });

/**
 * Üretim adedi ve fire girişi. Sağlam adet sipariş adedine ulaşınca iş tamamlanır;
 * ulaşmazsa (fire veya düşük verim) iş devam eder ve otomatik planlama kalan adedi yeniden planlar.
 */
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(); if (r.response) return r.response;
  const wo = await prisma.workOrder.findUnique({ where: { id: params.id }, select: { id: true, quantity: true, status: true, type: true } });
  if (!wo || wo.type !== "PRODUCTION") return jsonError("Production work order not found", 404);
  const own = await prisma.assignmentOperator.findFirst({ where: { userId: r.user.id, assignment: { workOrderId: wo.id, isRemoved: false } } });
  if (!canReportProduction(r.user, !!own)) return jsonError("You are not allowed to report production for this job", 403);
  const parsed = productionInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const { producedQty, scrapQty } = parsed.data;
  const good = producedQty - scrapQty;
  const done = wo.quantity != null && good >= wo.quantity;
  const updated = await prisma.workOrder.update({
    where: { id: wo.id },
    data: {
      producedQty, scrapQty,
      status: done ? "COMPLETED" : producedQty > 0 && wo.status !== "DELAYED" ? "IN_PROGRESS" : wo.status,
      completedAt: done ? new Date() : null,
    },
  });
  await audit(r.user.id, "PRODUCTION_REPORT", "WorkOrder", wo.id, { producedQty, scrapQty });
  return NextResponse.json({ ...updated, remaining: wo.quantity != null ? Math.max(0, wo.quantity - good) : null });
}
