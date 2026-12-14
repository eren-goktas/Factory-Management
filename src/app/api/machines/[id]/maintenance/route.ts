import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { MAINTENANCE_ROLES } from "@/lib/roles-and-statuses";
import { notifyAffectedPlanners } from "@/lib/schedule-service";
import { audit } from "@/lib/audit";
import { withinShift } from "@/lib/shift-calendar";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  return NextResponse.json(await prisma.maintenancePeriod.findMany({ where: { machineId: params.id }, orderBy: { startTime: "asc" } }));
}

/** FR-05: bakım dönemi kaydı. FR-06: etkilenen atamalar yanıtta döner ve planlamacılara bildirilir. */
export async function POST(req: Request, { params }: P) {
  const r = await requireUser(MAINTENANCE_ROLES); if (r.response) return r.response;
  const machine = await prisma.machine.findUnique({ where: { id: params.id } });
  if (!machine) return jsonError("Machine not found", 404);
  const b = await req.json().catch(() => ({}));
  const s = new Date(b.startTime), e = new Date(b.endTime);
  if (isNaN(+s) || isNaN(+e) || e <= s) return jsonError("Enter a valid start/end time");
  if (!withinShift(+s, +e)) return jsonError("Maintenance must be within one working day, between 08:00 and 19:00");
  const type = b.type === "BREAKDOWN" ? "BREAKDOWN" : "PLANNED";
  const description = typeof b.description === "string" && b.description.trim() ? b.description.trim() : type === "BREAKDOWN" ? "Breakdown" : "Maintenance";

  const period = await prisma.maintenancePeriod.create({ data: { machineId: machine.id, startTime: s, endTime: e, description, type } });
  const affected = await notifyAffectedPlanners(machine, s, e, type === "BREAKDOWN" ? "breakdown" : "maintenance");
  await audit(r.user.id, "MAINTENANCE_CREATE", "MaintenancePeriod", period.id, { machine: machine.name, affected: affected.length });
  return NextResponse.json({ period, affected: affected.map((a) => ({ id: a.id, workOrder: a.workOrder.code, scheduleId: a.schedule.id, scheduleStatus: a.schedule.status, startTime: a.startTime, endTime: a.endTime })) }, { status: 201 });
}
