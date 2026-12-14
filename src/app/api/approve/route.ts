import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { jsonError, requireUser, zodError } from "@/lib/api-guard";
import { notifyRole } from "@/lib/technician-assignment";

const schema = z.object({
  workOrderId: z.string().min(1),
  action: z.enum(["PLANNER_APPROVE", "PLANNER_REJECT", "MANAGER_APPROVE", "MANAGER_REJECT"]),
  workerId: z.string().optional(), // Planlamacı önerilen teknisyeni değiştirebilir
  comment: z.string().optional(),
});

// Akış: AI_SUGGESTED → (Planlamacı) MANAGER_PENDING → (Müdür) ACTIVE; red → REJECTED
const RULES = {
  PLANNER_APPROVE: { roles: ["PLANNER", "ADMIN"], from: "AI_SUGGESTED", to: "MANAGER_PENDING" },
  PLANNER_REJECT: { roles: ["PLANNER", "ADMIN"], from: "AI_SUGGESTED", to: "REJECTED" },
  MANAGER_APPROVE: { roles: ["MANAGER", "ADMIN"], from: "MANAGER_PENDING", to: "ACTIVE" },
  MANAGER_REJECT: { roles: ["MANAGER", "ADMIN"], from: "MANAGER_PENDING", to: "REJECTED" },
} as const;

export async function PATCH(req: Request) {
  const { user, response } = await requireUser(["PLANNER", "MANAGER", "ADMIN"]);
  if (response) return response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const { workOrderId, action, workerId, comment } = parsed.data;
  const rule = RULES[action];
  if (!(rule.roles as readonly string[]).includes(user.role)) return jsonError("You are not allowed to do this", 403);

  const wo = await prisma.workOrder.findUnique({ where: { id: workOrderId } });
  if (!wo) return jsonError("Work order not found", 404);
  if (wo.approvalStatus !== rule.from) return jsonError(`This work order is not eligible for this action (status: ${wo.approvalStatus})`, 409);

  const data: Record<string, unknown> = { approvalStatus: rule.to };
  if (action === "PLANNER_APPROVE") {
    const chosen = workerId ?? wo.aiSuggestedWorkerId;
    if (!chosen) return jsonError("No technician selected");
    data.workerId = chosen;
  }
  if (action === "MANAGER_APPROVE") { data.assignedAt = new Date(); data.status = "SCHEDULED"; }

  const updated = await prisma.workOrder.update({ where: { id: wo.id }, data, include: { worker: true } });
  const changed = action === "PLANNER_APPROVE" && workerId && workerId !== wo.aiSuggestedWorkerId;
  await prisma.approvalEvent.create({
    data: { workOrderId: wo.id, fromStatus: wo.approvalStatus, toStatus: rule.to, userId: user.id, note: [changed ? "Technician changed" : null, comment].filter(Boolean).join(" · ") || null },
  });

  if (action === "PLANNER_APPROVE") await notifyRole("MANAGER", `Awaiting your approval: ${wo.code}`, "/approvals");
  if (action === "MANAGER_APPROVE" && updated.workerId)
    await prisma.notification.create({ data: { userId: updated.workerId, title: `New task assigned: ${wo.code}`, link: `/work-orders/${wo.id}` } });
  if (rule.to === "REJECTED") await notifyRole("PLANNER", `Reddedildi: ${wo.code}${comment ? ` — ${comment}` : ""}`, "/approvals");

  return NextResponse.json(updated);
}
