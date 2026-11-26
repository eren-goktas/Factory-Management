import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireUser, jsonError } from "@/lib/api";
import { ROLES } from "@/lib/constants";
import { audit } from "@/lib/audit";

const select = { id: true, name: true, email: true, role: true, createdAt: true };

export async function GET() {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  return NextResponse.json(await prisma.user.findMany({ select, orderBy: { createdAt: "asc" } }));
}

export async function POST(req: Request) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (!b.name || !b.email || !b.password || !ROLES.includes(b.role)) return jsonError("Ad, e-posta, şifre ve geçerli rol zorunludur");
  if (await prisma.user.findUnique({ where: { email: b.email } })) return jsonError("Bu e-posta zaten kayıtlı", 409);
  const user = await prisma.user.create({ data: { name: b.name, email: b.email, role: b.role, password: await bcrypt.hash(b.password, 10) }, select });
  await audit(r.user.id, "USER_CREATE", "User", user.id);
  return NextResponse.json(user, { status: 201 });
}
