import { prisma } from "@/lib/database";
import { dateInputToMidnight, HOUR_MS, toDateInput } from "@/lib/date-format";

const DAY = 24 * HOUR_MS;

/** Jobs of approved schedules only: drafts and plans waiting for approval are never shown here. */
const approved = { isRemoved: false, schedule: { status: "APPROVED" } } as const;

const jobInclude = {
  workOrder: { select: { id: true, code: true, quantity: true, producedQty: true, scrapQty: true, part: { select: { code: true, name: true } } } },
  machine: { select: { id: true, name: true } },
  operators: { include: { user: { select: { id: true, name: true, position: true, lunchGroup: true } } } },
  setupBy: { select: { id: true, name: true, position: true, lunchGroup: true } },
} as const;

/**
 * Days that have an approved plan (yyyy-mm-dd, factory time), from a week ago onwards.
 * A day appears here only once a schedule covering it is approved.
 */
export async function approvedPlanDays(now = new Date()): Promise<string[]> {
  const rows = await prisma.assignment.findMany({
    where: { ...approved, endTime: { gte: new Date(+now - 7 * DAY) } },
    select: { startTime: true }, orderBy: { startTime: "asc" },
  });
  return [...new Set(rows.map((r) => toDateInput(r.startTime)))];
}

/** Picks the day to show: the one asked for if it has a plan, otherwise today, otherwise the next planned day. */
export function pickDay(days: string[], wanted: string | undefined, today: string): string | null {
  if (wanted && days.includes(wanted)) return wanted;
  if (days.includes(today)) return today;
  return days.find((d) => d > today) ?? days.at(-1) ?? null;
}

/** Approved plan of one day: every machine with its jobs, who works where, and who is on leave. */
export async function getDailyPlan(day: string) {
  const start = dateInputToMidnight(day), end = new Date(+start + DAY);
  const [machines, jobs, maintenance, crew, absences] = await Promise.all([
    prisma.machine.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, description: true, isActive: true } }),
    prisma.assignment.findMany({ where: { ...approved, startTime: { lt: end }, endTime: { gt: start } }, include: jobInclude, orderBy: { startTime: "asc" } }),
    prisma.maintenancePeriod.findMany({ where: { startTime: { lt: end }, endTime: { gt: start }, OR: [{ scheduleId: null }, { schedule: { status: "APPROVED" } }] } }),
    prisma.crewDay.findMany({ where: { date: { gte: start, lt: end }, schedule: { status: "APPROVED" } }, include: { user: { select: { id: true, name: true, position: true, lunchGroup: true } } } }),
    prisma.absence.findMany({ where: { date: { gte: start, lt: end } }, include: { user: { select: { id: true, name: true } } } }),
  ]);
  const machineName = new Map(machines.map((m) => [m.id, m.name]));
  // Who works where: the crew list of the approved plan, plus everyone named on a job (operator or setter)
  const people = new Map<string, { id: string; name: string; position: string; machines: Set<string>; lunchGroup: string }>();
  const person = (u: { id: string; name: string; position: string; lunchGroup: string }) =>
    people.get(u.id) ?? people.set(u.id, { id: u.id, name: u.name, position: u.position, machines: new Set(), lunchGroup: u.lunchGroup }).get(u.id)!;
  for (const c of crew) {
    const p = person(c.user); p.lunchGroup = c.lunchGroup;
    if (c.machineId) p.machines.add(machineName.get(c.machineId) ?? "—");
  }
  for (const j of jobs) {
    for (const o of j.operators) person(o.user).machines.add(j.machine.name);
    if (j.setupBy) person(j.setupBy).machines.add(`${j.machine.name} (setup)`);
  }
  return {
    machines: machines.map((m) => ({
      ...m,
      jobs: jobs.filter((j) => j.machineId === m.id),
      maintenance: maintenance.filter((p) => p.machineId === m.id),
      crew: [...people.values()].filter((p) => p.machines.has(m.name)).map((p) => ({ id: p.id, name: p.name, lunchGroup: p.lunchGroup })),
    })),
    people: [...people.values()]
      .map((p) => ({ id: p.id, name: p.name, position: p.position, machine: p.machines.size ? [...p.machines].join(", ") : null, lunchGroup: p.lunchGroup }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    absences: absences.map((a) => ({ id: a.user.id, name: a.user.name, reason: a.reason })),
  };
}

/**
 * What every machine is doing right now in the approved plan: the running job (or the next one today),
 * the part, how many pieces are done, and who is at the machine.
 */
export async function getMachineBoard(now = new Date()) {
  const end = new Date(+dateInputToMidnight(toDateInput(now)) + DAY);
  const [machines, jobs, maintenance] = await Promise.all([
    prisma.machine.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    prisma.assignment.findMany({ where: { ...approved, endTime: { gt: now }, startTime: { lt: end } }, include: jobInclude, orderBy: { startTime: "asc" } }),
    prisma.maintenancePeriod.findMany({ where: { startTime: { lte: now }, endTime: { gt: now } }, select: { machineId: true, type: true, description: true, endTime: true } }),
  ]);
  return machines.map((m) => {
    const mine = jobs.filter((j) => j.machineId === m.id);
    const current = mine.find((j) => j.startTime <= now) ?? null;
    return { ...m, current, next: current ? null : mine[0] ?? null, maintenance: maintenance.find((p) => p.machineId === m.id) ?? null };
  });
}
