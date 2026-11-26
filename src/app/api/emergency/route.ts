import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { jsonError, requireUser, zodError } from "@/lib/api";
import { notifyRole, runAiAssign } from "@/lib/ai-assign";

const schema = z.object({ machineId: z.string().min(1), description: z.string().min(3, "Açıklama en az 3 karakter olmalı") });

const SKILLS_BY_CATEGORY: Record<string, string> = {
  CNC: "MEKANIK,ELEKTRIK,CNC", TORNA: "MEKANIK,CNC", PRES: "HIDROLIK,MEKANIK", KAYNAK: "KAYNAK,ELEKTRIK", TASLAMA: "MEKANIK",
};

const STEPS = [
  ["Makineyi güvenli durdur, kilitle-etiketle (LOTO) uygula", 15],
  ["Arıza belirtilerini ve hata kodlarını kayıt altına al", 15],
  ["Arıza kaynağını tespit et (görsel + ölçüm)", 45],
  ["Arızalı parçayı onar veya değiştir", 120],
  ["Deneme çalıştırması yap, değerleri kontrol et", 30],
  ["Bakım formunu doldur, makineyi üretime teslim et", 15],
] as const;

export async function POST(req: Request) {
  const { user, response } = await requireUser();
  if (response) return response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const machine = await prisma.machine.findUnique({ where: { id: parsed.data.machineId } });
  if (!machine) return jsonError("Makine bulunamadı", 404);

  const now = new Date();
  const count = await prisma.workOrder.count({ where: { type: "BREAKDOWN" } });
  const wo = await prisma.workOrder.create({
    data: {
      code: `ARZ-${now.getTime().toString(36).toUpperCase()}-${count + 1}`,
      title: `ACİL ARIZA: ${machine.name}`,
      description: parsed.data.description,
      durationHours: 4,
      priority: "URGENT",
      type: "BREAKDOWN",
      requiredSkills: SKILLS_BY_CATEGORY[machine.category] ?? "MEKANIK",
      equipment: JSON.stringify(["Kilitleme-etiketleme seti", "Multimetre", "Takım çantası", "Yedek parça kiti"]),
      plannedStart: now,
      plannedEnd: new Date(now.getTime() + 4 * 3600_000),
      machineId: machine.id,
      approvalStatus: "AI_SUGGESTED",
      steps: { create: STEPS.map(([title, durationMinutes], i) => ({ order: i + 1, title, durationMinutes })) },
    },
  });
  await prisma.maintenancePeriod.create({
    data: { machineId: machine.id, startTime: wo.plannedStart!, endTime: wo.plannedEnd!, description: `Arıza: ${parsed.data.description}`, type: "BREAKDOWN", workOrderId: wo.id },
  });
  await prisma.approvalEvent.create({ data: { workOrderId: wo.id, toStatus: "CREATED", userId: user.id, note: "Acil arıza bildirildi" } });

  let ai = null;
  try { ai = await runAiAssign(wo.id, user.id); } catch { /* teknisyen yoksa planlamacı manuel atar */ }
  const msg = `ACİL ARIZA: ${machine.name} — ${parsed.data.description}`;
  await notifyRole("PLANNER", msg, "/approvals");
  await notifyRole("MANAGER", msg, "/approvals");
  return NextResponse.json({ workOrder: wo, suggestion: ai?.suggestion ?? null }, { status: 201 });
}
