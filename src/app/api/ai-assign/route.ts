import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { jsonError, requireUser, zodError } from "@/lib/api-guard";
import { runAiAssign } from "@/lib/technician-assignment";

const schema = z.object({ workOrderId: z.string().min(1) });

/** Teknisyen önerisini (yeniden) üretir. Onay sürecindeki veya tamamlanmış işler geri alınamaz. */
export async function POST(req: Request) {
  const { user, response } = await requireUser(["PLANNER", "MANAGER", "ADMIN", "SUPERVISOR"]);
  if (response) return response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const wo = await prisma.workOrder.findUnique({ where: { id: parsed.data.workOrderId }, select: { approvalStatus: true, completedAt: true } });
  if (!wo) return jsonError("Work order not found", 404);
  if (wo.completedAt || wo.approvalStatus === "ACTIVE" || wo.approvalStatus === "MANAGER_PENDING")
    return jsonError("Cannot suggest for approved, pending or completed jobs", 409);
  try {
    return NextResponse.json(await runAiAssign(parsed.data.workOrderId, user.id));
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "AI assignment failed", 422);
  }
}
