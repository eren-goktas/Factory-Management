import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { ABSENCE_ROLES } from "@/lib/constants";

export async function DELETE(_: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(ABSENCE_ROLES); if (r.response) return r.response;
  try {
    const a = await prisma.absence.delete({ where: { id: params.id } });
    await audit(r.user.id, "ABSENCE_DELETE", "User", a.userId, { date: a.date.toISOString() });
    return NextResponse.json({ ok: true });
  } catch { return jsonError("Leave record not found", 404); }
}
