import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { jsonError, requireUser, zodError } from "@/lib/api-guard";
import { canUpdateTaskSteps } from "@/lib/roles-and-statuses";

const schema = z.object({ isDone: z.boolean() });

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const { user, response } = await requireUser();
  if (response) return response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const step = await prisma.taskStep.findUnique({ where: { id: params.id }, include: { workOrder: true } });
  if (!step) return jsonError("Step not found", 404);
  if (!canUpdateTaskSteps(user, step.workOrder.workerId)) return jsonError("Only the assigned technician, a supervisor or a planner can update this task", 403);

  const updated = await prisma.taskStep.update({
    where: { id: step.id },
    data: parsed.data.isDone ? { isDone: true, doneAt: new Date(), doneBy: user.id } : { isDone: false, doneAt: null, doneBy: null },
  });
  // Tüm adımlar bittiyse iş emrini tamamla, aksi halde başladı say
  const remaining = await prisma.taskStep.count({ where: { workOrderId: step.workOrderId, isDone: false } });
  await prisma.workOrder.update({
    where: { id: step.workOrderId },
    data: remaining === 0 ? { status: "COMPLETED", completedAt: new Date() } : { status: "IN_PROGRESS", completedAt: null },
  });
  return NextResponse.json({ step: updated, remaining });
}
