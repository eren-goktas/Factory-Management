import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { MAINTENANCE_ROLES } from "@/lib/roles-and-statuses";
import { audit } from "@/lib/audit";

export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(MAINTENANCE_ROLES); if (r.response) return r.response;
  const p = await prisma.maintenancePeriod.findUnique({ where: { id: params.id } });
  if (!p) return jsonError("Maintenance record not found", 404);
  if (p.workOrderId) return jsonError("A maintenance/breakdown record linked to a work order cannot be deleted here", 409);
  await prisma.maintenancePeriod.delete({ where: { id: p.id } });
  await audit(r.user.id, "MAINTENANCE_DELETE", "MaintenancePeriod", p.id);
  return NextResponse.json({ ok: true });
}
