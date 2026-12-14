import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/database";
import TaskSteps from "./TaskSteps";
import PartPhoto from "@/components/PartPhoto";
import { formatDuration } from "@/lib/date-format";
import { canUpdateTaskSteps, canViewWorkOrder } from "@/lib/roles-and-statuses";

const fmt = (d: Date | null) => (d ? d.toLocaleString("en-GB", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "—");
const APPROVAL_TR: Record<string, string> = { AI_SUGGESTED: "AI Suggestion (awaiting planner)", MANAGER_PENDING: "Awaiting manager approval", ACTIVE: "Active", REJECTED: "Rejected", CREATED: "Created" };
const PRIO_TR: Record<string, string> = { URGENT: "Urgent", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };
const TYPE_TR: Record<string, string> = { PRODUCTION: "Production", MAINTENANCE: "Maintenance", BREAKDOWN: "Breakdown" };

export default async function WorkOrderDetail({ params }: { params: { id: string } }) {
  const session = await auth();
  const wo = await prisma.workOrder.findUnique({
    where: { id: params.id },
    include: { machine: true, worker: true, steps: { orderBy: { order: "asc" } }, events: { include: { user: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!wo) notFound();
  const user = session!.user;
  const onAssignment = user.role === "WORKER"
    ? !!(await prisma.assignmentOperator.findFirst({ where: { userId: user.id, assignment: { workOrderId: wo.id, isRemoved: false } } }))
    : false;
  // A worker who is not on this job gets the same page as for a missing order.
  if (!canViewWorkOrder(user, wo.workerId, onAssignment)) notFound();
  let equipment: string[] = [];
  try { equipment = JSON.parse(wo.equipment); } catch { /* geçersiz JSON */ }
  const totalMin = wo.steps.reduce((s, x) => s + x.durationMinutes, 0);
  const canEdit = canUpdateTaskSteps(user, wo.workerId);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <PartPhoto text={wo.title ?? wo.description} className="float-right ml-4 h-32 w-32" />
        <h1 className="text-2xl font-bold">{wo.code} — {wo.title ?? wo.description}</h1>
        <p className="text-slate-600">{wo.description}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-lg border bg-white p-4 text-sm md:grid-cols-3">
        <div><span className="text-slate-500">Type:</span> {TYPE_TR[wo.type] ?? wo.type}</div>
        <div><span className="text-slate-500">Priority:</span> <span className={wo.priority === "URGENT" ? "font-bold text-red-600" : ""}>{PRIO_TR[wo.priority] ?? wo.priority}</span></div>
        <div><span className="text-slate-500">Machine:</span> {wo.machine?.name ?? "—"}</div>
        <div><span className="text-slate-500">Technician:</span> {wo.worker?.name ?? "Unassigned"}</div>
        <div><span className="text-slate-500">Approval status:</span> {APPROVAL_TR[wo.approvalStatus] ?? wo.approvalStatus}</div>
        <div><span className="text-slate-500">Required skill:</span> {wo.requiredSkills || "—"}</div>
        <div><span className="text-slate-500">Planned start:</span> {fmt(wo.plannedStart)}</div>
        <div><span className="text-slate-500">Planned end:</span> {fmt(wo.plannedEnd)}</div>
        <div><span className="text-slate-500">Estimated time:</span> {formatDuration(wo.durationHours)}{totalMin > 0 && <> (steps: {formatDuration(totalMin / 60)} of work)</>}</div>
      </div>

      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Required Equipment</h2>
        {equipment.length ? <ul className="grid list-disc grid-cols-1 gap-1 pl-5 text-sm md:grid-cols-2">{equipment.map((e) => <li key={e}>{e}</li>)}</ul> : <p className="text-sm text-slate-500">No equipment defined.</p>}
      </section>

      <TaskSteps canEdit={canEdit} steps={wo.steps.map((s) => ({ id: s.id, order: s.order, title: s.title, details: s.details, durationMinutes: s.durationMinutes, isDone: s.isDone }))} />

      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Approval History</h2>
        {!wo.events.length ? <p className="text-sm text-slate-500">No records.</p> : (
          <ol className="space-y-1 text-sm">{wo.events.map((e) => (
            <li key={e.id}>{fmt(e.createdAt)} · <b>{APPROVAL_TR[e.toStatus] ?? e.toStatus}</b> · {e.user?.name ?? "AI Sistemi"}{e.note ? ` — ${e.note}` : ""}</li>
          ))}</ol>
        )}
      </section>
    </div>
  );
}
