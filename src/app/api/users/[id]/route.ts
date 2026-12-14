import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { userInput } from "@/lib/users";
import { audit } from "@/lib/audit";

type P = { params: { id: string } };
const select = { id: true, name: true, email: true, role: true, position: true, lunchGroup: true, skills: true, createdAt: true };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  const u = await prisma.user.findUnique({ where: { id: params.id }, select });
  return u ? NextResponse.json(u) : jsonError("User not found", 404);
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  // Boş alanlar "değiştirme" demektir; mevki ve beceriler ise boş bırakılarak temizlenebilir
  const parsed = userInput.partial().safeParse(Object.fromEntries(Object.entries(b).filter(([k, v]) => v != null && (v !== "" || k === "position" || k === "skills"))));
  if (!parsed.success) return zodError(parsed.error);
  const { password, ...data } = parsed.data;
  if (data.role && params.id === r.user.id && data.role !== r.user.role) return jsonError("You cannot change your own role");
  if (data.email) {
    const other = await prisma.user.findUnique({ where: { email: data.email } });
    if (other && other.id !== params.id) return jsonError("This email is already registered", 409);
  }
  try {
    const u = await prisma.user.update({ where: { id: params.id }, data: { ...data, ...(password ? { password: await bcrypt.hash(password, 10) } : {}) }, select });
    await audit(r.user.id, "USER_UPDATE", "User", u.id, { fields: Object.keys(data).concat(password ? ["password"] : []) });
    return NextResponse.json(u);
  } catch { return jsonError("User not found", 404); }
}

export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  if (params.id === r.user.id) return jsonError("You cannot delete your own account");
  try {
    await prisma.user.delete({ where: { id: params.id } });
    await audit(r.user.id, "USER_DELETE", "User", params.id);
    return NextResponse.json({ ok: true });
  } catch { return jsonError("User could not be deleted (related records may exist)", 409); }
}
