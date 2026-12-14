import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { jsonError, requireUser, zodError } from "@/lib/api-guard";
import { notifyRole, runAiAssign } from "@/lib/technician-assignment";
import { notifyAffectedPlanners } from "@/lib/schedule-service";
import { fitInShift } from "@/lib/shift-calendar";

const schema = z.object({ machineId: z.string().min(1), description: z.string().trim().min(3, "Description must be at least 3 characters").max(500) });

const SKILLS_BY_CATEGORY: Record<string, string> = {
  CNC: "MECHANICAL,ELECTRICAL,CNC", LATHE: "MECHANICAL,CNC", PRESS: "HYDRAULIC,MECHANICAL", WELDING: "WELDING,ELECTRICAL", GRINDING: "MECHANICAL",
};

const STEPS = [
  ["Stop the machine safely, apply lockout-tagout (LOTO)", 15],
  ["Record the symptoms and error codes", 15],
  ["Find the root cause (visual + measurement)", 45],
  ["Repair or replace the faulty part", 120],
  ["Do a trial run and check the values", 30],
  ["Fill in the maintenance form, hand the machine back to production", 15],
] as const;

export async function POST(req: Request) {
  const { user, response } = await requireUser();
  if (response) return response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const machine = await prisma.machine.findUnique({ where: { id: parsed.data.machineId } });
  if (!machine) return jsonError("Machine not found", 404);

  const now = new Date();
  // Repair window inside the shift: up to 4 h, never past 19:00 (after hours it moves to the next working day)
  const [repairStart, repairEnd] = fitInShift(+now, 4 * 60);
  const count = await prisma.workOrder.count({ where: { type: "BREAKDOWN" } });
  const wo = await prisma.workOrder.create({
    data: {
      code: `ARZ-${now.getTime().toString(36).toUpperCase()}-${count + 1}`,
      title: `URGENT BREAKDOWN: ${machine.name}`,
      description: parsed.data.description,
      durationHours: 4,
      priority: "URGENT",
      type: "BREAKDOWN",
      requiredSkills: SKILLS_BY_CATEGORY[machine.category] ?? "MECHANICAL",
      equipment: JSON.stringify(["Lockout-tagout kit", "Multimeter", "Tool bag", "Spare parts kit"]),
      plannedStart: new Date(repairStart),
      plannedEnd: new Date(repairEnd),
      machineId: machine.id,
      approvalStatus: "AI_SUGGESTED",
      steps: { create: STEPS.map(([title, durationMinutes], i) => ({ order: i + 1, title, durationMinutes })) },
    },
  });
  await prisma.maintenancePeriod.create({
    data: { machineId: machine.id, startTime: wo.plannedStart!, endTime: wo.plannedEnd!, description: `Breakdown: ${parsed.data.description}`, type: "BREAKDOWN", workOrderId: wo.id },
  });
  await prisma.approvalEvent.create({ data: { workOrderId: wo.id, toStatus: "CREATED", userId: user.id, note: "Urgent breakdown reported" } });

  let ai = null;
  try { ai = await runAiAssign(wo.id, user.id); } catch { /* teknisyen yoksa planlamacı manuel atar */ }
  const msg = `URGENT BREAKDOWN: ${machine.name} — ${parsed.data.description}`;
  const [, , affected] = await Promise.all([
    notifyRole("PLANNER", msg, "/approvals"),
    notifyRole("MANAGER", msg, "/approvals"),
    notifyAffectedPlanners(machine, wo.plannedStart!, wo.plannedEnd!, "breakdown"), // FR-06
  ]);
  return NextResponse.json({ workOrder: wo, suggestion: ai?.suggestion ?? null, affectedAssignments: affected.length }, { status: 201 });
}
