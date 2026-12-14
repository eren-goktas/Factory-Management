import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { addDays, dayStart } from "@/lib/shift-calendar";
import { POSITION_RANK, STAFF_MANAGER_ROLES } from "@/lib/roles-and-statuses";
import { staffInput } from "@/lib/users";
import { audit } from "@/lib/audit";

/** Atölye personeli (usta, operatör, çırak), becerileri, yemek grupları ve önümüzdeki 31 günün izinleri. Pasifler sonda. */
export async function GET() {
  const r = await requireUser(["PLANNER", "MANAGER", "SUPERVISOR", "ADMIN"]); if (r.response) return r.response;
  const from = dayStart(Date.now());
  const staff = await prisma.user.findMany({
    where: { position: { in: ["USTA", "OPERATOR", "CIRAK"] } },
    select: {
      id: true, name: true, email: true, position: true, skills: true, lunchGroup: true, isActive: true,
      absences: { where: { date: { gte: new Date(addDays(from, -7)), lt: new Date(addDays(from, 31)) } }, orderBy: { date: "asc" } },
    },
  });
  staff.sort((a, b) => Number(b.isActive) - Number(a.isActive) || (POSITION_RANK[b.position] ?? 0) - (POSITION_RANK[a.position] ?? 0) || a.name.localeCompare(b.name, "tr"));
  return NextResponse.json(staff);
}

/** UC-10: yeni atölye çalışanı. Giriş için WORKER rolüyle hesap açılır; planlayıcı bir sonraki planda onu kullanır. */
export async function POST(req: Request) {
  const r = await requireUser(STAFF_MANAGER_ROLES); if (r.response) return r.response;
  const parsed = staffInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const d = parsed.data;
  if (await prisma.user.findUnique({ where: { email: d.email } })) return jsonError("This email is already registered", 409);
  const u = await prisma.user.create({
    data: { name: d.name, email: d.email, password: await bcrypt.hash(d.password, 10), role: "WORKER", position: d.position, lunchGroup: d.lunchGroup, skills: d.skills ?? "" },
    select: { id: true, name: true, email: true, position: true, skills: true, lunchGroup: true, isActive: true },
  });
  await audit(r.user.id, "STAFF_CREATE", "User", u.id, { name: u.name, position: u.position });
  return NextResponse.json(u, { status: 201 });
}
