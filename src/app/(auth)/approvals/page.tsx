import { auth } from "@/auth";
import { prisma } from "@/lib/database";
import ApprovalCard from "./ApprovalCard";
import { scoreCandidates } from "@/lib/technician-assignment";

export default async function ApprovalsPage() {
  const session = await auth();
  const role = session!.user.role;
  const showPlanner = role === "PLANNER" || role === "ADMIN";
  const showManager = role === "MANAGER" || role === "ADMIN";

  const include = { machine: true, worker: true, steps: { select: { id: true } } } as const;
  const [aiItems, mgrItems, techs] = await Promise.all([
    showPlanner ? prisma.workOrder.findMany({ where: { approvalStatus: "AI_SUGGESTED" }, include, orderBy: [{ priority: "desc" }, { plannedStart: "asc" }] }) : [],
    showManager ? prisma.workOrder.findMany({ where: { approvalStatus: "MANAGER_PENDING" }, include, orderBy: { plannedStart: "asc" } }) : [],
    prisma.user.findMany({ where: { role: { in: ["WORKER", "SUPERVISOR"] } }, select: { id: true, name: true, skills: true }, orderBy: { name: "asc" } }),
  ]);
  const nameOf = (id: string | null) => techs.find((t) => t.id === id)?.name ?? "—";
  // Same rules as the AI suggestion, for every technician, so the planner can compare any choice with the AI's
  const scored = new Map(await Promise.all([...aiItems, ...mgrItems].map(async (w) => [w.id, await scoreCandidates(w.id)] as const)));

  const toCard = (w: (typeof aiItems)[number]) => ({
    id: w.id, code: w.code, title: w.title ?? w.description, description: w.description, priority: w.priority, type: w.type,
    machine: w.machine?.name ?? "—", plannedStart: w.plannedStart?.toISOString() ?? null, plannedEnd: w.plannedEnd?.toISOString() ?? null,
    aiScore: w.aiScore, aiReason: w.aiReason ? (JSON.parse(w.aiReason).summary as string) : null,
    suggestedId: w.aiSuggestedWorkerId, suggestedName: nameOf(w.aiSuggestedWorkerId), workerId: w.worker?.id ?? null, workerName: w.worker?.name ?? null,
    requiredSkills: w.requiredSkills, stepCount: w.steps.length,
    scores: Object.fromEntries((scored.get(w.id) ?? []).map((c) => [c.userId, { score: c.score, reasons: c.reasons }])),
  });

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Approval Queues</h1>
      {showPlanner && (
        <section>
          <h2 className="mb-3 font-semibold">AI Suggestions — Planner Approval ({aiItems.length})</h2>
          {!aiItems.length ? <p className="text-sm text-slate-500">No pending AI suggestions.</p> : (
            <div className="grid gap-4 lg:grid-cols-2">{aiItems.map((w) => <ApprovalCard key={w.id} mode="PLANNER" item={toCard(w)} techs={techs} />)}</div>
          )}
        </section>
      )}
      {showManager && (
        <section>
          <h2 className="mb-3 font-semibold">Planner Approved — Manager Approval ({mgrItems.length})</h2>
          {!mgrItems.length ? <p className="text-sm text-slate-500">No work orders awaiting your approval.</p> : (
            <div className="grid gap-4 lg:grid-cols-2">{mgrItems.map((w) => <ApprovalCard key={w.id} mode="MANAGER" item={toCard(w)} techs={techs} />)}</div>
          )}
        </section>
      )}
    </div>
  );
}
