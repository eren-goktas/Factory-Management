import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { getScheduleConflicts } from "@/lib/schedule-service";
import { isEditableSchedule } from "@/lib/roles-and-statuses";
import { notifyRole } from "@/lib/technician-assignment";
import { audit } from "@/lib/audit";

export async function POST(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Schedule not found", 404);
  if (!isEditableSchedule(s.status)) return jsonError("Only draft or rejected schedules can be submitted", 409);
  const conflicts = await getScheduleConflicts(s);
  if (conflicts.length) return jsonError("Cannot submit until conflicts are resolved", 409, { conflicts });
  const u = await prisma.schedule.update({ where: { id: s.id }, data: { status: "PENDING" } });
  await Promise.all([
    audit(r.user.id, "SCHEDULE_SUBMIT", "Schedule", s.id),
    notifyRole("MANAGER", "A schedule is awaiting your approval", `/schedules/${s.id}/approve`),
  ]);
  return NextResponse.json(u);
}
