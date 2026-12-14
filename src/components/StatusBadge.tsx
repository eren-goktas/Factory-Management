import { SCHEDULE_STATUS_LABELS, type ScheduleStatus } from "@/lib/roles-and-statuses";

const COLORS: Record<string, string> = {
  DRAFT: "bg-slate-200 text-slate-800", PENDING: "bg-amber-100 text-amber-800",
  APPROVED: "bg-green-100 text-green-800", REJECTED: "bg-red-100 text-red-800",
  SUPERSEDED: "bg-slate-100 text-slate-500",
};

export default function StatusBadge({ status }: { status: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLORS[status] ?? ""}`}>{SCHEDULE_STATUS_LABELS[status as ScheduleStatus] ?? status}</span>;
}
