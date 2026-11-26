import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["MANAGER", "ADMIN"]); if (r.response) return r.response;
  const s = await prisma.schedule.findUnique({ where: { id: params.id } });
  if (!s) return jsonError("Çizelge bulunamadı", 404);
  if (s.status !== "PENDING") return jsonError("Yalnızca onay bekleyen çizelgeler reddedilebilir", 409);
  const b = await req.json().catch(() => ({}));
  const u = await prisma.schedule.update({ where: { id: s.id }, data: { status: "DRAFT", notes: b.reason ? `Red gerekçesi: ${b.reason}` : s.notes } });
  await audit(r.user.id, "SCHEDULE_REJECT", "Schedule", s.id, b.reason);
  return NextResponse.json(u);
}
