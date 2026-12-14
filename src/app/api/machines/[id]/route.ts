import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { MACHINE_CATEGORIES, type MachineCategory } from "@/lib/roles-and-statuses";
import { audit } from "@/lib/audit";
import { notifyAffectedPlanners } from "@/lib/schedule-service";

type P = { params: { id: string } };

export async function GET(_: Request, { params }: P) {
  const r = await requireUser(); if (r.response) return r.response;
  const m = await prisma.machine.findUnique({ where: { id: params.id }, include: { maintenance: true } });
  return m ? NextResponse.json(m) : jsonError("Machine not found", 404);
}

export async function PUT(req: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER", "MAINTENANCE"]); if (r.response) return r.response;
  const b = await req.json().catch(() => ({}));
  if (b.isActive !== undefined && typeof b.isActive !== "boolean") return jsonError("Invalid status");
  if (b.name !== undefined && (typeof b.name !== "string" || !b.name.trim() || b.name.length > 100)) return jsonError("Enter a valid machine name");
  if (b.description != null && (typeof b.description !== "string" || b.description.length > 500)) return jsonError("Invalid description");
  if (b.category &&!MACHINE_CATEGORIES.includes(b.category as MachineCategory)) return jsonError("Invalid machine type");
  const num = (k: string, min: number, max: number, int = false) => {
    if (b[k] === undefined) return undefined;
    const v = Number(b[k]);
    if (b[k] === null || b[k] === "" || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) throw new Error(`Invalid value: ${k}`);
    return v;
  };
  let params2;
  try {
    params2 = {
      operatorsRequired: num("operatorsRequired", 1, 5, true),
      // Çubuk kapasitesi boş bırakılabilir (sınır yok)
      maxBarDiameter: b.maxBarDiameter === null || b.maxBarDiameter === "" ? null : num("maxBarDiameter", 1, 200),
      efficiency: num("efficiency", 0.1, 1), targetEfficiency: num("targetEfficiency", 0.1, 1),
      maintenanceIntervalHours: num("maintenanceIntervalHours", 1, 1000), maintenanceMinutes: num("maintenanceMinutes", 5, 600, true),
      hoursSinceMaintenance: num("hoursSinceMaintenance", 0, 10000),
    };
  } catch (e) { return jsonError((e as Error).message); }
  if (b.runsUnattended !== undefined && typeof b.runsUnattended !== "boolean") return jsonError("Invalid value: runsUnattended");
  // Bakım mühendisi yalnızca kullanılabilirliği ve bakım sayacını değiştirebilir (Vision §8: makine durumu güncelleme)
  const data = r.user.role === "MAINTENANCE"
    ? { isActive: b.isActive, hoursSinceMaintenance: params2.hoursSinceMaintenance }
    : { name: b.name, description: b.description, isActive: b.isActive, category: b.category, runsUnattended: b.runsUnattended, ...params2 };
  try {
    const m = await prisma.machine.update({ where: { id: params.id }, data });
    await audit(r.user.id, "MACHINE_UPDATE", "Machine", m.id, data);
    return NextResponse.json(m);
  } catch { return jsonError("Machine could not be updated", 404); }
}

/**
 * Makineyi çıkarır. Geçmiş ataması veya iş emri olan makine silinmez, kullanım dışı (emekli) yapılır:
 * raporlar ve onaylı geçmiş bozulmaz. Gelecekteki atamaları varsa planlamacı bilgilendirilir.
 */
export async function DELETE(_: Request, { params }: P) {
  const r = await requireUser(["ADMIN", "PLANNER"]); if (r.response) return r.response;
  const m = await prisma.machine.findUnique({ where: { id: params.id }, include: { _count: { select: { assignments: true, workOrders: true } } } });
  if (!m) return jsonError("Machine not found", 404);
  if (!m._count.assignments && !m._count.workOrders) {
    await prisma.machine.delete({ where: { id: m.id } });
    await audit(r.user.id, "MACHINE_DELETE", "Machine", m.id, { name: m.name });
    return NextResponse.json({ mode: "deleted", affected: 0 });
  }
  await prisma.machine.update({ where: { id: m.id }, data: { isActive: false } });
  const affected = await notifyAffectedPlanners(m, new Date(), new Date(Date.now() + 31 * 24 * 3600_000), "was retired and");
  await audit(r.user.id, "MACHINE_RETIRE", "Machine", m.id, { name: m.name, affected: affected.length });
  return NextResponse.json({ mode: "retired", affected: affected.length });
}
