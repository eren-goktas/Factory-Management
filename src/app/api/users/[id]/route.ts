import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { ROLES } from "@/lib/constants";
import { audit } from "@/lib/audit";

type P = { params: { id: string } };
const select = { id: true, name: true, email: true, role: true, createdAt: true };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  const u = await prisma.user.findUnique({ where: { id: params.id }, select });
  return u ? NextResponse.json(u) : jsonError("Kullanıcı bulunamadı", 404);
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (b.role && !ROLES.includes(b.role)) return jsonError("Geçersiz rol");
  const data: Record<string, unknown> = {};
  for (const k of ["name", "email", "role"]) if (b[k]) data[k] = b[k];
  if (b.password) data.password = await bcrypt.hash(b.password, 10);
  try {
    const u = await prisma.user.update({ where: { id: params.id }, data, select });
    await audit(r.user.id, "USER_UPDATE", "User", u.id);
    return NextResponse.json(u);
  } catch { return jsonError("Kullanıcı güncellenemedi", 404); }
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  if (params.id === r.user.id) return jsonError("Kendi hesabınızı silemezsiniz");
  try {
    await prisma.user.delete({ where: { id: params.id } });
    await audit(r.user.id, "USER_DELETE", "User", params.id);
    return NextResponse.json({ ok: true });
  } catch { return jsonError("Kullanıcı silinemedi (ilişkili kayıtlar olabilir)", 409); }
}
