import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { isEditableSchedule } from "@/lib/roles-and-statuses";
import { runAutoPlan } from "@/lib/auto-plan-service";
import { audit } from "@/lib/audit";

/** Taslak çizelgeyi otomatik planlar. Çakışmalar yine onaya göndermeden önce kontrol edilir. */
export async function POST(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Schedule not found", 404);
  if (!isEditableSchedule(s.status)) return jsonError("This schedule cannot be edited", 409);
  const result = await runAutoPlan(s.id);
  await audit(r.user.id, "SCHEDULE_AUTO_PLAN", "Schedule", s.id, { assignments: result.chunks.length, warnings: result.warnings.length });
  return NextResponse.json({ assignments: result.chunks.length, maintenance: result.maintenance.length, warnings: result.warnings });
}
