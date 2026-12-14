import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { computeFlags } from "@/lib/schedule-changes";
import { isEditableSchedule } from "@/lib/roles-and-statuses";
import { pickOperators, validateAssignmentInput } from "@/lib/schedule-service";

type P = { params: { id: string; assignmentId: string } };

async function load(p: P["params"]) {
  const a = await prisma.assignment.findFirst({ where: { id: p.assignmentId, scheduleId: p.id }, include: { schedule: true } });
  if (!a) return { err: jsonError("Assignment not found", 404) };
  if (!isEditableSchedule(a.schedule.status)) return { err: jsonError("This schedule cannot be edited", 409) };
  return { a };
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const { a, err } = await load(params); if (err) return err;
  const b = await req.json().catch(() => ({}));
  const start = b.startTime ? new Date(b.startTime) : a.startTime;
  const next = {
    machineId: typeof b.machineId === "string" ? b.machineId : a.machineId,
    startTime: start,
    // Yalnızca başlangıç değiştiyse süreyi koru
    endTime: b.endTime ? new Date(b.endTime) : b.startTime ? new Date(+start + (+a.endTime - +a.startTime)) : a.endTime,
    isRemoved: typeof b.isRemoved === "boolean" ? b.isRemoved : a.isRemoved,
  };
  const invalid = await validateAssignmentInput(next, a.schedule.weekStart);
  if (invalid) return jsonError(invalid);
  const flags = computeFlags({ ...a, ...next });
  // Makine veya gün değiştiyse ekip yeniden seçilir (o gün o makinenin ekibi ya da boştaki yetkin operatörler)
  const moved = next.machineId !== a.machineId || new Date(next.startTime).toDateString() !== a.startTime.toDateString();
  const machine = moved ? await prisma.machine.findUnique({ where: { id: next.machineId } }) : null;
  const operatorIds = machine ? await pickOperators(prisma, a.scheduleId, machine, next.startTime, next.endTime, a.id) : null;
  return NextResponse.json(await prisma.assignment.update({
    where: { id: a.id },
    data: { ...next, ...flags, ...(operatorIds ? { operators: { deleteMany: {}, create: operatorIds.map((userId) => ({ userId })) } } : {}) },
  }));
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const { a, err } = await load(params); if (err) return err;
  // Onaylı planda olan atama ✖ olarak işaretlenir; hiç onaylanmamışsa tamamen silinir
  if (a.lastApprovedStartTime) return NextResponse.json(await prisma.assignment.update({ where: { id: a.id }, data: { isRemoved: true } }));
  await prisma.assignment.delete({ where: { id: a.id } });
  return NextResponse.json({ ok: true, deleted: true });
}
