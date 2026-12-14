import { prisma } from "@/lib/database";

const splitSkills = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export interface Candidate { userId: string; name: string; score: number; reasons: string[] }

/**
 * Kural tabanlı atama motoru: beceri eşleşmesi (+40), tarih çakışması (-50),
 * yük dengesi (en az işi olana +10), acil işlerde müsait olana ek +20.
 */
export async function scoreCandidates(workOrderId: string): Promise<Candidate[]> {
  const wo = await prisma.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
  const required = splitSkills(wo.requiredSkills);
  const start = wo.plannedStart ?? new Date();
  const end = wo.plannedEnd ?? new Date(start.getTime() + wo.durationHours * 3600_000);

  // Absence.date is the start of the day: an absence overlaps the job when date > start − 24 h and date < end.
  const techs = await prisma.user.findMany({
    where: {
      role: { in: ["WORKER", "SUPERVISOR"] },
      isActive: true,
      absences: { none: { date: { gt: new Date(start.getTime() - 24 * 3600_000), lt: end } } },
    },
    include: { workOrders: { where: { id: { not: wo.id }, completedAt: null, approvalStatus: { not: "REJECTED" } } } },
  });
  const loads = techs.map((t) => t.workOrders.length);
  const minLoad = loads.length ? Math.min(...loads) : 0;

  return techs
    .map((t) => {
      const reasons: string[] = [];
      let score = 0;
      const skills = splitSkills(t.skills);
      const matched = required.filter((r) => skills.includes(r));
      if (required.length === 0 || matched.length > 0) {
        const pts = required.length ? Math.round((40 * matched.length) / required.length) : 40;
        score += pts;
        reasons.push(required.length ? `Skill match: ${matched.join(", ")} (+${pts})` : "No special skill required (+40)");
      } else reasons.push("Missing required skill (0)");
      const conflict = t.workOrders.some((o) => o.plannedStart && o.plannedEnd && o.plannedStart < end && o.plannedEnd > start);
      if (conflict) { score -= 50; reasons.push("Has another task in this period (-50)"); }
      else if (wo.priority === "URGENT") { score += 20; reasons.push("Available for urgent job (+20)"); }
      if (t.workOrders.length === minLoad) { score += 10; reasons.push(`Lowest workload: ${t.workOrders.length} tasks (+10)`); }
      return { userId: t.id, name: t.name, score, reasons };
    })
    .sort((a, b) => b.score - a.score);
}

/** En uygun teknisyeni önerir, iş emrini AI_SUGGESTED yapar ve olay kaydı oluşturur. */
export async function runAiAssign(workOrderId: string, actorId?: string) {
  const candidates = await scoreCandidates(workOrderId);
  const best = candidates[0];
  if (!best) throw new Error("No suitable technician found");
  const before = await prisma.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
  const wo = await prisma.workOrder.update({
    where: { id: workOrderId },
    data: {
      approvalStatus: "AI_SUGGESTED",
      aiSuggestedWorkerId: best.userId,
      aiScore: best.score,
      aiReason: JSON.stringify({ summary: best.reasons.join(" · "), candidates: candidates.slice(0, 3) }),
    },
  });
  await prisma.approvalEvent.create({
    data: { workOrderId, fromStatus: before.approvalStatus, toStatus: "AI_SUGGESTED", userId: actorId ?? null, note: `AI suggestion: ${best.name} (score ${best.score})` },
  });
  await notifyRole("PLANNER", `AI suggestion ready: ${wo.code} → ${best.name}`, "/approvals");
  return { workOrder: wo, suggestion: best, candidates };
}

export async function notifyRole(role: string, title: string, link?: string) {
  const users = await prisma.user.findMany({ where: { role }, select: { id: true } });
  if (!users.length) return;
  await prisma.notification.createMany({ data: users.map((u) => ({ userId: u.id, role, title, link: link ?? null })) });
}
