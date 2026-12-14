import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser } from "@/lib/api-guard";
import { loadVisibleSchedule } from "@/lib/schedule-service";

/** Çizelgenin günlük ekip dağılımı, yemek grupları ve izinliler. */
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(); if (r.response) return r.response;
  const v = await loadVisibleSchedule(params.id, r.user); if (v.response) return v.response;
  const from = v.schedule.weekStart, to = new Date(+from + 31 * 24 * 3600_000);
  const [crew, absences] = await Promise.all([
    prisma.crewDay.findMany({ where: { scheduleId: params.id }, include: { user: { select: { id: true, name: true, position: true } } }, orderBy: { date: "asc" } }),
    prisma.absence.findMany({ where: { date: { gte: from, lt: to } }, include: { user: { select: { id: true, name: true, position: true } } } }),
  ]);
  return NextResponse.json({ crew, absences });
}
