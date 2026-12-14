import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { seesApprovedOnly } from "@/lib/roles-and-statuses";
import { audit } from "@/lib/audit";
import { getActiveSchedule } from "@/lib/schedule-service";

export async function GET() {
  const r = await requireUser(); if (r.response) return r.response;
  const where = seesApprovedOnly(r.user.role) ? { status: "APPROVED" } : {};
  return NextResponse.json(await prisma.schedule.findMany({ where, include: { creator: { select: { name: true } }, _count: { select: { assignments: true } } }, orderBy: [{ weekStart: "desc" }, { createdAt: "desc" }] }));
}

export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  const ws = new Date(b.weekStart);
  if (isNaN(+ws)) return jsonError("Enter a valid week start");
  ws.setHours(0, 0, 0, 0);
  // İsteğe bağlı: aktif onaylı çizelgedeki atamaları yeni taslağa kopyala (revizyon oluşturma)
  const base = b.copyFromActive ? await getActiveSchedule() : null;
  const s = await prisma.schedule.create({
    data: {
      weekStart: ws, notes: typeof b.notes === "string" ? b.notes : null, createdBy: r.user.id,
      assignments: base ? { create: base.assignments.map((a) => ({
        workOrderId: a.workOrderId, machineId: a.machineId, startTime: a.startTime, endTime: a.endTime, isNew: false,
        lastApprovedStartTime: a.startTime, lastApprovedEndTime: a.endTime, lastApprovedMachineId: a.machineId,
      })) } : undefined,
    },
  });
  await audit(r.user.id, "SCHEDULE_CREATE", "Schedule", s.id, base ? { copiedFrom: base.id } : undefined);
  return NextResponse.json(s, { status: 201 });
}
