import { prisma } from "@/lib/database";

export async function audit(
  userId: string | null,
  action: string,
  entityType: string,
  entityId?: string | null,
  details?: unknown,
) {
  await prisma.auditLog.create({
    data: {
      userId,
      action,
      entityType,
      entityId: entityId ?? null,
      details: details === undefined ? null : typeof details === "string" ? details : JSON.stringify(details),
    },
  });
}
