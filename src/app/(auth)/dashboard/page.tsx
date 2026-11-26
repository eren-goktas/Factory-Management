import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import StatusBadge from "@/components/StatusBadge";
import EmergencyButton from "@/components/EmergencyButton";

const fmt = (d: Date) => d.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

function Card({ title, value }: { title: string; value: number | string }) {
  return <div className="rounded-lg border bg-white p-4"><div className="text-sm text-slate-500">{title}</div><div className="text-3xl font-bold">{value}</div></div>;
}

async function ScheduleList({ status, link }: { status: string; link?: (id: string) => string }) {
  const items = await prisma.schedule.findMany({ where: { status }, orderBy: { weekStart: "desc" }, include: { _count: { select: { assignments: true } } } });
  if (!items.length) return <p className="text-sm text-slate-500">Kayıt yok.</p>;
  return (
    <ul className="divide-y rounded border bg-white">
      {items.map((s) => (
        <li key={s.id} className="flex items-center justify-between p-3 text-sm">
          <span>Hafta: {fmt(s.weekStart)} · {s._count.assignments} atama</span>
          <span className="flex items-center gap-3"><StatusBadge status={s.status} />{link && <Link className="text-blue-600 underline" href={link(s.id)}>Aç</Link>}</span>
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
        <h1 className="text-2xl font-bold">Gösterge Paneli</h1>
        <EmergencyButton machines={await prisma.machine.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })} />
      </div>
      <MyTasks userId={userId} />
      {searchParams.yetkisiz && <p className="rounded bg-red-50 p-3 text-sm text-red-700">Bu sayfaya erişim yetkiniz yok.</p>}

      {role === "PLANNER" && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Card title="Bekleyen Taslaklar" value={await prisma.schedule.count({ where: { status: { in: ["DRAFT", "REJECTED"] } } })} />
            <Card title="Aktif İş Emirleri" value={await prisma.workOrder.count({ where: { status: { not: "COMPLETED" } } })} />
            <Link href="/approvals"><Card title="AI Önerileri (onay bekliyor)" value={await prisma.workOrder.count({ where: { approvalStatus: "AI_SUGGESTED" } })} /></Link>
          </div>
          <h2 className="font-semibold">Taslak Çizelgeler</h2>
          <ScheduleList status="DRAFT" link={(id) => `/schedules/${id}`} />
        </>
      )}

      {role === "MANAGER" && (
        <>
          <div className="grid grid-cols-2 gap-4">
            <Card title="Onay Bekleyen Çizelgeler" value={await prisma.schedule.count({ where: { status: "PENDING" } })} />
            <Link href="/approvals"><Card title="Onayınızı Bekleyen İş Emirleri" value={await prisma.workOrder.count({ where: { approvalStatus: "MANAGER_PENDING" } })} /></Link>
          </div>
          <ScheduleList status="PENDING" link={(id) => `/schedules/${id}/approve`} />
        </>
      )}

      {role === "SUPERVISOR" && (
        <>
          <h2 className="font-semibold">Onaylanmış Çizelgeler</h2>
          <ScheduleList status="APPROVED" />
        </>
      )}

      {role === "WORKER" && <WorkerAssignments userId={userId} />}

      {role === "ADMIN" && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Card title="Kullanıcılar" value={await prisma.user.count()} />
          <Card title="Makineler" value={await prisma.machine.count()} />
          <Card title="İş Emirleri" value={await prisma.workOrder.count()} />
          <Card title="Çizelgeler" value={await prisma.schedule.count()} />
          <Card title="Onay Bekleyen" value={await prisma.schedule.count({ where: { status: "PENDING" } })} />
          <Card title="Bakım Dönemleri" value={await prisma.maintenancePeriod.count()} />
          <Card title="Denetim Kayıtları" value={await prisma.auditLog.count()} />
        </div>
      )}
    </div>
  );
}

async function WorkerAssignments({ userId }: { userId: string }) {
  const items = await prisma.assignment.findMany({
    where: { isRemoved: false, schedule: { status: "APPROVED" }, workOrder: { workerId: userId } },
    include: { workOrder: true, machine: true }, orderBy: { startTime: "asc" },
  });
  return (
    <div>
      <h2 className="mb-2 font-semibold">Atamalarım</h2>
      {!items.length ? <p className="text-sm text-slate-500">Onaylanmış atamanız yok.</p> : (
        <table className="w-full rounded border bg-white text-sm">
          <thead className="bg-slate-100 text-left"><tr><th className="p-2">İş Emri</th><th className="p-2">Makine</th><th className="p-2">Başlangıç</th><th className="p-2">Bitiş</th></tr></thead>
          <tbody>{items.map((a) => <tr key={a.id} className="border-t"><td className="p-2">{a.workOrder.code} — {a.workOrder.description}</td><td className="p-2">{a.machine.name}</td><td className="p-2">{fmt(a.startTime)}</td><td className="p-2">{fmt(a.endTime)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

async function MyTasks({ userId }: { userId: string }) {
  const items = await prisma.workOrder.findMany({
    where: { workerId: userId, approvalStatus: "ACTIVE", completedAt: null },
    include: { machine: true, steps: { select: { isDone: true } } }, orderBy: { plannedStart: "asc" },
  });
  if (!items.length) return null;
  return (
    <div>
      <h2 className="mb-2 font-semibold">Görevlerim</h2>
      <ul className="divide-y rounded border bg-white">{items.map((w) => {
        const done = w.steps.filter((s) => s.isDone).length;
        return (
          <li key={w.id} className="flex items-center justify-between p-3 text-sm">
            <Link href={`/work-orders/${w.id}`} className="text-blue-700 hover:underline">{w.code} — {w.title ?? w.description} ({w.machine?.name ?? "—"})</Link>
            <span className="text-slate-600">{done}/{w.steps.length} adım · {w.plannedStart ? fmt(w.plannedStart) : "—"}</span>
          </li>
        );
      })}</ul>
    </div>
  );
}
