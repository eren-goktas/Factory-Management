import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { userInput } from "@/lib/users";
import { audit } from "@/lib/audit";

const select = { id: true, name: true, email: true, role: true, position: true, lunchGroup: true, skills: true, createdAt: true };

export async function GET() {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  return NextResponse.json(await prisma.user.findMany({ select, orderBy: { createdAt: "asc" } }));
}

export async function POST(req: Request) {
  const r = await requireUser(["ADMIN"]); if (r.response) return r.response;
  const parsed = userInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const { password, ...data } = parsed.data;
  if (await prisma.user.findUnique({ where: { email: data.email } })) return jsonError("This email is already registered", 409);
  const user = await prisma.user.create({ data: { ...data, password: await bcrypt.hash(password, 10) }, select });
  await audit(r.user.id, "USER_CREATE", "User", user.id);
  return NextResponse.json(user, { status: 201 });
}
