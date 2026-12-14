import { taskProgress, type StepLike } from "@/lib/task-progress";

/** Percentage bar for a maintenance or breakdown task, e.g. "45% · 3/6 steps". */
export default function TaskProgressBar({ steps, className = "" }: { steps: StepLike[]; className?: string }) {
  if (!steps.length) return <span className="text-xs text-slate-400">No steps</span>;
  const p = taskProgress(steps);
  const color = p.percent === 100 ? "bg-green-600" : p.percent > 0 ? "bg-blue-600" : "bg-slate-300";
  return (
    <div className={`flex min-w-[9rem] items-center gap-2 ${className}`} title={`${p.done} of ${p.total} steps done, weighted by planned minutes`}>
      <div className="h-2 flex-1 rounded bg-slate-200" role="progressbar" aria-valuenow={p.percent} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-2 rounded ${color}`} style={{ width: `${p.percent}%` }} />
      </div>
      <span className="whitespace-nowrap text-xs font-medium text-slate-700">{p.percent}% · {p.done}/{p.total}</span>
    </div>
  );
}
