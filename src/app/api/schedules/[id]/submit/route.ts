import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { getScheduleConflicts } from "@/lib/schedule";
import { audit } from "@/lib/audit";

export async function POST(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Çizelge bulunamadı", 404);
  if (!["DRAFT", "REJECTED"].includes(s.status)) return jsonError("Yalnızca taslak çizelgeler onaya gönderilebilir", 409);
  const conflicts = await getScheduleConflicts(s.id);
  if (conflicts.length) return jsonError("Çakışmalar çözülmeden onaya gönderilemez", 409, { conflicts });
  const u = await prisma.schedule.update({ where: { id: s.id }, data: { status: "PENDING" } });
  await audit(r.user.id, "SCHEDULE_SUBMIT", "Schedule", s.id);
  return NextResponse.json(u);
}
