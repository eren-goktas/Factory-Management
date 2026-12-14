import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-guard";
import { getScheduleConflicts, loadVisibleSchedule } from "@/lib/schedule-service";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(); if (r.response) return r.response;
  const v = await loadVisibleSchedule(params.id, r.user); if (v.response) return v.response;
  return NextResponse.json(await getScheduleConflicts(v.schedule));
}
