import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { audit } from "@/lib/audit";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["MANAGER", "ADMIN"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Schedule not found", 404);
  if (s.status !== "PENDING") return jsonError("Only schedules pending approval can be rejected", 409);
  const b = await req.json().catch(() => ({}));
  const reason = typeof b.reason === "string" ? b.reason.trim().slice(0, 500) : "";
  const u = await prisma.schedule.update({ where: { id: s.id }, data: { status: "REJECTED", notes: reason ? `Rejection reason: ${reason}` : s.notes } });
  await audit(r.user.id, "SCHEDULE_REJECT", "Schedule", s.id, reason || undefined);
  return NextResponse.json(u);
}
