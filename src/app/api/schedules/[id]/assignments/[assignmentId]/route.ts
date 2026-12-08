import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { computeFlags } from "@/lib/changes";
import { EDITABLE_SCHEDULE_STATUSES, type ScheduleStatus } from "@/lib/constants";

type P = { params: { id: string; assignmentId: string } };

async function load(p: P["params"]) {
  const a = await prisma.assignment.findFirst({ where: { id: p.assignmentId, scheduleId: p.id }, include: { schedule: true } });
  if (!a) return { err: jsonError("Atama bulunamadı", 404) };
  if (!EDITABLE_SCHEDULE_STATUSES.includes(a.schedule.status as ScheduleStatus)) return { err: jsonError("Bu çizelge düzenlenemez", 409) };
  return { a };
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const { a, err } = await load(params); if (err) return err;
  const b = await req.json().catch(() => ({}));
  const next = {
    machineId: b.machineId ?? a.machineId,
    startTime: b.startTime ? new Date(b.startTime) : a.startTime,
    endTime: b.endTime ? new Date(b.endTime) : b.startTime ? new Date(+new Date(b.startTime) + (+a.endTime - +a.startTime)) : a.endTime,
    isRemoved: b.isRemoved ?? a.isRemoved,
  };
  const flags = computeFlags({ ...a, ...next });
  return NextResponse.json(await prisma.assignment.update({ where: { id: a.id }, data: { ...next, ...flags } }));
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const { a, err } = await load(params); if (err) return err;
  // Onaylı planda olan atama ✖ olarak işaretlenir; hiç onaylanmamışsa tamamen silinir
  if (a.lastApprovedStartTime) return NextResponse.json(await prisma.assignment.update({ where: { id: a.id }, data: { isRemoved: true } }));
  await prisma.assignment.delete({ where: { id: a.id } });
  return NextResponse.json({ ok: true, deleted: true });
}
