import { NextResponse } from "next/server";
import { requireUser, jsonError } from "@/lib/api-guard";
import { approveSchedule, ApprovalError } from "@/lib/schedule-service";
import { notifyRole } from "@/lib/technician-assignment";
import { audit } from "@/lib/audit";

export async function POST(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["MANAGER", "ADMIN"]); if (r.response) return r.response;
  try {
    const { schedule, supersededCount } = await approveSchedule(params.id, r.user.id);
    await Promise.all([
      audit(r.user.id, "SCHEDULE_APPROVE", "Schedule", schedule.id, { supersededCount }),
      notifyRole("SUPERVISOR", "A new approved production schedule was published", `/schedules/${schedule.id}`),
    ]);
    return NextResponse.json(schedule);
  } catch (e) {
    if (e instanceof ApprovalError) return jsonError(e.message, e.status, e.extra);
    return jsonError("Approval could not be saved; the current approved schedule is unchanged", 500);
  }
}
