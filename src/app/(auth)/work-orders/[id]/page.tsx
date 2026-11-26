import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import TaskSteps from "./TaskSteps";

const fmt = (d: Date | null) => (d ? d.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "—");
const APPROVAL_TR: Record<string, string> = { AI_SUGGESTED: "AI Önerisi (Planlamacı onayı bekliyor)", MANAGER_PENDING: "Müdür onayı bekliyor", ACTIVE: "Aktif", REJECTED: "Reddedildi", CREATED: "Oluşturuldu" };
const PRIO_TR: Record<string, string> = { URGENT: "Acil", HIGH: "Yüksek", MEDIUM: "Orta", LOW: "Düşük" };
const TYPE_TR: Record<string, string> = { PRODUCTION: "Üretim", MAINTENANCE: "Bakım", BREAKDOWN: "Arıza" };

export default async function WorkOrderDetail({ params }: { params: { id: string } }) {
  const session = await auth();
  const wo = await prisma.workOrder.findUnique({
    where: { id: params.id },
    include: { machine: true, worker: true, steps: { orderBy: { order: "asc" } }, events: { include: { user: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!wo) notFound();
  let equipment: string[] = [];
  try { equipment = JSON.parse(wo.equipment); } catch { /* geçersiz JSON */ }
  const totalMin = wo.steps.reduce((s, x) => s + x.durationMinutes, 0);
  const canEdit = session!.user.role !== "WORKER" || wo.workerId === session!.user.id;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{wo.code} — {wo.title ?? wo.description}</h1>
        <p className="text-slate-600">{wo.description}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-lg border bg-white p-4 text-sm md:grid-cols-3">
        <div><span className="text-slate-500">Tür:</span> {TYPE_TR[wo.type] ?? wo.type}</div>
        <div><span className="text-slate-500">Öncelik:</span> <span className={wo.priority === "URGENT" ? "font-bold text-red-600" : ""}>{PRIO_TR[wo.priority] ?? wo.priority}</span></div>
        <div><span className="text-slate-500">Makine:</span> {wo.machine?.name ?? "—"}</div>
        <div><span className="text-slate-500">Teknisyen:</span> {wo.worker?.name ?? "Atanmadı"}</div>
        <div><span className="text-slate-500">Onay durumu:</span> {APPROVAL_TR[wo.approvalStatus] ?? wo.approvalStatus}</div>
        <div><span className="text-slate-500">Gerekli beceri:</span> {wo.requiredSkills || "—"}</div>
        <div><span className="text-slate-500">Plan başlangıç:</span> {fmt(wo.plannedStart)}</div>
        <div><span className="text-slate-500">Plan bitiş:</span> {fmt(wo.plannedEnd)}</div>
        <div><span className="text-slate-500">Tahmini süre:</span> {wo.durationHours} saat (adımlar: {Math.round(totalMin / 60 * 10) / 10} saat iş)</div>
      </div>

      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Gerekli Ekipman</h2>
        {equipment.length ? <ul className="grid list-disc grid-cols-1 gap-1 pl-5 text-sm md:grid-cols-2">{equipment.map((e) => <li key={e}>{e}</li>)}</ul> : <p className="text-sm text-slate-500">Ekipman tanımlanmamış.</p>}
      </section>

      <TaskSteps canEdit={canEdit} steps={wo.steps.map((s) => ({ id: s.id, order: s.order, title: s.title, details: s.details, durationMinutes: s.durationMinutes, isDone: s.isDone }))} />

      <section className="rounded-lg border bg-white p-4">
        <h2 className="mb-2 font-semibold">Onay Geçmişi</h2>
        {!wo.events.length ? <p className="text-sm text-slate-500">Kayıt yok.</p> : (
          <ol className="space-y-1 text-sm">{wo.events.map((e) => (
            <li key={e.id}>{fmt(e.createdAt)} · <b>{APPROVAL_TR[e.toStatus] ?? e.toStatus}</b> · {e.user?.name ?? "AI Sistemi"}{e.note ? ` — ${e.note}` : ""}</li>
          ))}</ol>
        )}
      </section>
    </div>
  );
}
