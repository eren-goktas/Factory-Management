import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/database";
import StatusBadge from "@/components/StatusBadge";
import EmergencyButton from "@/components/EmergencyButton";
import TaskProgressBar from "@/components/TaskProgressBar";
import MachineBoard from "@/components/MachineBoard";

const fmt = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

function Card({ title, value }: { title: string; value: number | string }) {
  return <div className="rounded-lg border bg-white p-4"><div className="text-sm text-slate-500">{title}</div><div className="text-3xl font-bold">{value}</div></div>;
}

async function ScheduleList({ status, link }: { status: string; link?: (id: string) => string }) {
  const items = await prisma.schedule.findMany({ where: { status }, orderBy: { weekStart: "desc" }, include: { _count: { select: { assignments: true } } } });
  if (!items.length) return <p className="text-sm text-slate-500">No records.</p>;
  return (
    <ul className="divide-y rounded border bg-white">
      {items.map((s) => (
        <li key={s.id} className="flex items-center justify-between p-3 text-sm">
          <span>Week: {fmt(s.weekStart)} · {s._count.assignments} assignments</span>
          <span className="flex items-center gap-3"><StatusBadge status={s.status} />{link && <Link className="text-blue-600 underline" href={link(s.id)}>Open</Link>}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: { yetkisiz?: string } }) {
  const session = await auth();
  const role = session!.user.role;
  const userId = session!.user.id;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <EmergencyButton machines={await prisma.machine.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })} />
      </div>
      <MyTasks userId={userId} />
      {searchParams.yetkisiz && <p className="rounded bg-red-50 p-3 text-sm text-red-700">You do not have access to that page.</p>}

      {role === "PLANNER" && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Card title="Open Drafts" value={await prisma.schedule.count({ where: { status: { in: ["DRAFT", "REJECTED"] } } })} />
            <Card title="Active Work Orders" value={await prisma.workOrder.count({ where: { status: { not: "COMPLETED" } } })} />
            <Link href="/approvals"><Card title="AI Suggestions (pending)" value={await prisma.workOrder.count({ where: { approvalStatus: "AI_SUGGESTED" } })} /></Link>
          </div>
          <h2 className="font-semibold">Draft Schedules</h2>
          <ScheduleList status="DRAFT" link={(id) => `/schedules/${id}`} />
        </>
      )}

      {role === "MANAGER" && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Card title="Schedules Pending Approval" value={await prisma.schedule.count({ where: { status: "PENDING" } })} />
            <Link href="/approvals"><Card title="Work Orders Awaiting Your Approval" value={await prisma.workOrder.count({ where: { approvalStatus: "MANAGER_PENDING" } })} /></Link>
          </div>
          <ScheduleList status="PENDING" link={(id) => `/schedules/${id}/approve`} />
        </>
      )}

      {role === "SUPERVISOR" && (
        <>
          <h2 className="font-semibold">Active Approved Schedule</h2>
          <ScheduleList status="APPROVED" link={(id) => `/schedules/${id}`} />
        </>
      )}

      {role === "MAINTENANCE" && (
        <div className="grid grid-cols-2 gap-4">
          <Link href="/machines"><Card title="Upcoming maintenance periods" value={await prisma.maintenancePeriod.count({ where: { endTime: { gte: new Date() } } })} /></Link>
          <Link href="/machines"><Card title="Out-of-service machines" value={await prisma.machine.count({ where: { isActive: false } })} /></Link>
        </div>
      )}

      {role === "WORKER" && <WorkerAssignments userId={userId} />}

      {["PLANNER", "MANAGER", "SUPERVISOR", "MAINTENANCE", "ADMIN"].includes(role) && (
        <>
          <MachineBoard />
          <MaintenanceProgress />
        </>
      )}

      {role === "ADMIN" && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Card title="Users" value={await prisma.user.count()} />
          <Card title="Machines" value={await prisma.machine.count()} />
          <Card title="Work Orders" value={await prisma.workOrder.count()} />
          <Card title="Schedules" value={await prisma.schedule.count()} />
          <Card title="Pending Approval" value={await prisma.schedule.count({ where: { status: "PENDING" } })} />
          <Card title="Maintenance Periods" value={await prisma.maintenancePeriod.count()} />
          <Card title="Audit Logs" value={await prisma.auditLog.count()} />
        </div>
      )}
    </div>
  );
}

/** Çalışanın bugünkü makinesi, yemek grubu ve onaylı çizelgedeki işleri (operatör olarak veya usta olarak ayar). */
async function WorkerAssignments({ userId }: { userId: string }) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const [me, items, crew, absent] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { position: true, lunchGroup: true } }),
    prisma.assignment.findMany({
      where: { isRemoved: false, schedule: { status: "APPROVED" }, endTime: { gte: today }, OR: [{ operators: { some: { userId } } }, { setupById: userId }] },
      include: { workOrder: true, machine: true }, orderBy: { startTime: "asc" }, take: 30,
    }),
    prisma.crewDay.findFirst({ where: { userId, date: today, schedule: { status: "APPROVED" } }, include: { schedule: { select: { id: true } } } }),
    prisma.absence.findUnique({ where: { userId_date: { userId, date: today } } }),
  ]);
  const machine = crew?.machineId ? await prisma.machine.findUnique({ where: { id: crew.machineId }, select: { name: true, description: true } }) : null;
  const group = crew?.lunchGroup ?? me?.lunchGroup ?? "A";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border bg-white p-4"><div className="text-sm text-slate-500">Today</div>
          <div className="text-lg font-bold">{absent ? `On leave (${absent.reason})` : machine ? machine.name : me?.position === "USTA" ? "Setup / all machines" : "Standby"}</div>
          {machine?.description && <div className="text-xs text-slate-500">{machine.description}</div>}
        </div>
        <div className="rounded-lg border bg-white p-4"><div className="text-sm text-slate-500">Lunch group</div>
          <div className="text-lg font-bold">{group} · {group === "A" ? "12:45–13:45" : "13:45–14:45"}</div>
          <div className="text-xs text-slate-500">Short breaks 10:00 and 16:30 (15 min) · Shift 08:00–19:00</div>
        </div>
        {crew && <Link href={`/schedules/${crew.schedule.id}`} className="rounded-lg border bg-white p-4 hover:border-blue-400"><div className="text-sm text-slate-500">Schedule</div><div className="text-lg font-bold text-blue-700">Gantt and production entry →</div></Link>}
      </div>
      <h2 className="font-semibold">My Jobs</h2>
      {!items.length ? <p className="text-sm text-slate-500">You have no approved assignments.</p> : (
        <table className="w-full rounded border bg-white text-sm">
          <thead className="bg-slate-100 text-left"><tr><th className="p-2">Work Order</th><th className="p-2">Machine</th><th className="p-2">Task</th><th className="p-2">Start</th><th className="p-2">End</th></tr></thead>
          <tbody>{items.map((a) => (
            <tr key={a.id} className="border-t">
              <td className="p-2">{a.workOrder.code} — {a.workOrder.title ?? a.workOrder.description}</td><td className="p-2">{a.machine.name}</td>
              <td className="p-2">{a.setupById === userId ? `Setup (${a.setupMinutes} min)` : `Production${a.quantity != null ? ` · ${a.quantity} pcs` : ""}`}</td>
              <td className="p-2">{fmt(a.startTime)}</td><td className="p-2">{fmt(a.endTime)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}

async function MyTasks({ userId }: { userId: string }) {
  const items = await prisma.workOrder.findMany({
    where: { workerId: userId, approvalStatus: "ACTIVE", completedAt: null },
    include: { machine: true, steps: { select: { isDone: true, durationMinutes: true } } }, orderBy: { plannedStart: "asc" },
  });
  if (!items.length) return null;
  return (
    <div>
      <h2 className="mb-2 font-semibold">My Tasks</h2>
      <ul className="divide-y rounded border bg-white">{items.map((w) => (
        <li key={w.id} className="flex items-center justify-between gap-4 p-3 text-sm">
          <Link href={`/work-orders/${w.id}`} className="text-blue-700 hover:underline">{w.code} — {w.title ?? w.description} ({w.machine?.name ?? "—"})</Link>
          <div className="flex items-center gap-3">
            <TaskProgressBar steps={w.steps} className="w-44" />
            <span className="whitespace-nowrap text-slate-600">{w.plannedStart ? fmt(w.plannedStart) : "—"}</span>
          </div>
        </li>
      ))}</ul>
    </div>
  );
}

/** Open maintenance and breakdown tasks with their progress, for the people who follow them up. */
async function MaintenanceProgress() {
  const items = await prisma.workOrder.findMany({
    where: { type: { in: ["MAINTENANCE", "BREAKDOWN"] }, completedAt: null, approvalStatus: { not: "REJECTED" } },
    include: { machine: true, worker: { select: { name: true } }, steps: { select: { isDone: true, durationMinutes: true } } },
    orderBy: [{ plannedStart: "asc" }, { createdAt: "desc" }],
    take: 12,
  });
  if (!items.length) return null;
  return (
    <div>
      <h2 className="mb-2 font-semibold">Maintenance &amp; Breakdown Progress</h2>
      <table className="w-full rounded border bg-white text-sm">
        <thead className="bg-slate-100 text-left"><tr><th className="p-2">Task</th><th className="p-2">Machine</th><th className="p-2">Technician</th><th className="p-2">Progress</th></tr></thead>
        <tbody>{items.map((w) => (
          <tr key={w.id} className="border-t">
            <td className="p-2"><Link href={`/work-orders/${w.id}`} className="text-blue-700 hover:underline">{w.code}</Link> — {w.title ?? w.description}</td>
            <td className="p-2">{w.machine?.name ?? "—"}</td>
            <td className="p-2">{w.worker?.name ?? <span className="text-amber-700">Not assigned</span>}</td>
            <td className="p-2"><TaskProgressBar steps={w.steps} /></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
