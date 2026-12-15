import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { isEditableSchedule, seesApprovedOnly } from "@/lib/roles-and-statuses";
import { approvedCoverage, roundedNow } from "@/lib/auto-plan-service";
import { dayStart } from "@/lib/shift-calendar";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id }, include: { creator: { select: { name: true } }, approver: { select: { name: true } }, assignments: { include: { workOrder: { include: { part: { select: { code: true, name: true, complexity: true } } } }, machine: true, setupBy: { select: { id: true, name: true } }, operators: { include: { user: { select: { id: true, name: true } } } } }, orderBy: { startTime: "asc" } } } });
  if (!s || (seesApprovedOnly(r.user.role) && s.status !== "APPROVED")) return jsonError("Schedule not found", 404);
  // A draft for a later week: what the approved plan already covers is not "unscheduled" here
  const covered = isEditableSchedule(s.status) ? Object.fromEntries(await approvedCoverage(dayStart(+s.weekStart), roundedNow())) : {};
  return NextResponse.json({ ...s, covered });
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Schedule not found", 404);
  if (!isEditableSchedule(s.status)) return jsonError("This schedule cannot be edited", 409);
  const b = await req.json().catch(() => ({}));
  const weekStart = b.weekStart ? new Date(b.weekStart) : undefined;
  if (weekStart && isNaN(+weekStart)) return jsonError("Enter a valid week start");
  return NextResponse.json(await prisma.schedule.update({ where: { id: params.id }, data: { notes: typeof b.notes === "string" ? b.notes : undefined, weekStart } }));
}
