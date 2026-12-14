import { prisma } from "@/lib/database";
import { requireUser, jsonError } from "@/lib/api-guard";
import { csvResponse } from "@/lib/csv-export";
import { getActiveSchedule, maintenanceFor } from "@/lib/schedule-service";
import { machineReliability, machineUtilization } from "@/lib/reports";
import { formatDateTime as fmt } from "@/lib/date-format";

const DAY = 24 * 3600_000;

/** Excel ile açılan CSV dışa aktarma: schedule (?scheduleId=), work-orders, reports. */
export async function GET(req: Request, { params }: { params: { kind: string } }) {
  const r = await requireUser(["PLANNER", "MANAGER", "SUPERVISOR", "ADMIN"]); if (r.response) return r.response;
  const url = new URL(req.url);
  if (params.kind === "schedule") {
    const id = url.searchParams.get("scheduleId") ?? (await getActiveSchedule())?.id;
    if (!id) return jsonError("Schedule not found", 404);
    const s = await prisma.schedule.findUnique({
      where: { id },
      include: { assignments: { where: { isRemoved: false }, orderBy: [{ startTime: "asc" }], include: { machine: true, workOrder: true, setupBy: true, operators: { include: { user: true } } } } },
    });
    if (!s || (r.user.role === "SUPERVISOR" && s.status !== "APPROVED")) return jsonError("Schedule not found", 404);
    return csvResponse(`schedule-${s.weekStart.toISOString().slice(0, 10)}.csv`, [
      ["Work order", "Description", "Machine", "Start", "End", "Quantity", "Setup (min)", "Setter", "Operators", "Status"],
      ...s.assignments.map((a) => [a.workOrder.code, a.workOrder.title ?? a.workOrder.description, a.machine.name, fmt(a.startTime), fmt(a.endTime), a.quantity, a.setupMinutes, a.setupBy?.name, a.operators.map((o) => o.user.name).join(", "), a.workOrder.status]),
    ]);
  }
  if (params.kind === "work-orders") {
    const wos = await prisma.workOrder.findMany({ orderBy: { code: "asc" }, include: { machine: true } });
    return csvResponse("work-orders.csv", [
      ["Code", "Description", "Type", "Priority", "Status", "Machine type", "Quantity", "Produced", "Scrap", "Duration (h)", "Due", "Planned start", "Planned end", "Machine"],
      ...wos.map((w) => [w.code, w.title ?? w.description, w.type, w.priority, w.status, w.machineCategory, w.quantity, w.producedQty, w.scrapQty, w.durationHours, fmt(w.dueDate), fmt(w.plannedStart), fmt(w.plannedEnd), w.machine?.name]),
    ]);
  }
  if (params.kind === "reports") {
    const active = await getActiveSchedule();
    const from = active?.weekStart ?? new Date(), to = new Date(+from + 7 * DAY);
    const [machines, maintenance, shifts, breakdowns] = await Promise.all([
      prisma.machine.findMany({ orderBy: { name: "asc" } }),
      prisma.maintenancePeriod.findMany({ where: { endTime: { gt: from }, startTime: { lt: to }, ...(active ? maintenanceFor(active.id) : { scheduleId: null }) } }),
      prisma.shift.findMany({ where: { endTime: { gt: from }, startTime: { lt: to } } }),
      prisma.maintenancePeriod.findMany({ where: { type: "BREAKDOWN", scheduleId: null } }),
    ]);
    const util = machineUtilization(machines, active?.assignments ?? [], maintenance, shifts, from, to);
    const rel = machineReliability(machines, breakdowns, new Date(Date.now() - 30 * DAY), new Date());
    return csvResponse("reports.csv", [
      ["Machine", "Planned h", "Available h", "Utilization %", "Failures (30 d)", "Downtime h", "MTBF h", "MTTR h"],
      ...util.map((u) => { const x = rel.find((y) => y.machineId === u.machineId)!; return [u.name, u.plannedHours, u.availableHours, u.percent, x.failures, x.downtimeHours, x.mtbfHours, x.mttrHours]; }),
    ]);
  }
  return jsonError("Unknown export", 404);
}
