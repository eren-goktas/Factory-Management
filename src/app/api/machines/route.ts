import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { MACHINE_CATEGORIES } from "@/lib/roles-and-statuses";
import { maintenanceFor } from "@/lib/schedule-service";
import { audit } from "@/lib/audit";

/** ?scheduleId= verilirse o çizelgenin planlayıcı bakımları da döner; yoksa genel bakımlar ve aktif çizelgeninkiler. */
export async function GET(req: Request) {
  const r = await requireUser(); if (r.response) return r.response;
  const scheduleId = new URL(req.url).searchParams.get("scheduleId");
  const where = scheduleId ? maintenanceFor(scheduleId) : { OR: [{ scheduleId: null }, { schedule: { status: "APPROVED" } }] };
  return NextResponse.json(await prisma.machine.findMany({ include: { maintenance: { where, orderBy: { startTime: "asc" } } }, orderBy: { name: "asc" } }));
}

const machineInput = z.object({
  name: z.string().trim().min(1, "Machine name is required").max(40).regex(/^[A-Z0-9-]+$/i, "Use letters, digits and '-' in the machine name"),
  description: z.string().trim().max(200).optional().nullable(),
  category: z.enum(MACHINE_CATEGORIES, "Invalid machine type"),
  operatorsRequired: z.coerce.number().int().min(1, "At least 1 operator").max(5).default(1),
  runsUnattended: z.boolean().default(false),
  maxBarDiameter: z.union([z.coerce.number().positive().max(200), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v)),
  efficiency: z.coerce.number().min(0.1).max(1).default(0.9),
  targetEfficiency: z.coerce.number().min(0.1).max(1).default(0.85),
  maintenanceIntervalHours: z.coerce.number().min(1).max(1000).default(40),
  maintenanceMinutes: z.coerce.number().int().min(5).max(600).default(60),
});

/** Yeni makine: planlayıcı bir sonraki otomatik planlamada bu makineyi kullanır. */
export async function POST(req: Request) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const parsed = machineInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const name = parsed.data.name.toUpperCase();
  if (await prisma.machine.findUnique({ where: { name } })) return jsonError("A machine with this name already exists", 409);
  const m = await prisma.machine.create({ data: { ...parsed.data, name, hoursSinceMaintenance: 0 } });
  await audit(r.user.id, "MACHINE_CREATE", "Machine", m.id, { name: m.name, category: m.category });
  return NextResponse.json(m, { status: 201 });
}
