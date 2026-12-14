import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { dayStart } from "@/lib/shift-calendar";
import { audit } from "@/lib/audit";
import { ABSENCE_ROLES } from "@/lib/roles-and-statuses";

const absenceInput = z.object({
  userId: z.string().min(1, "Select an employee"),
  date: z.coerce.date("Enter a valid date"),
  reason: z.string().trim().min(1).max(60).default("Leave"),
});

/** Çalışanın gelmeyeceği günü kaydeder; otomatik planlama o günün ekibini buna göre kurar. */
export async function POST(req: Request) {
  const r = await requireUser(ABSENCE_ROLES); if (r.response) return r.response;
  const parsed = absenceInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const { userId, reason } = parsed.data;
  const date = new Date(dayStart(+parsed.data.date));
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { position: true } });
  if (!user?.position) return jsonError("Employee not found", 404);
  if (await prisma.absence.findUnique({ where: { userId_date: { userId, date } } })) return jsonError("Leave is already recorded for this day", 409);
  const absence = await prisma.absence.create({ data: { userId, date, reason } });
  await audit(r.user.id, "ABSENCE_CREATE", "User", userId, { date: date.toISOString(), reason });
  return NextResponse.json(absence, { status: 201 });
}
