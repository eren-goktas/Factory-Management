export const ROLES = ["ADMIN", "PLANNER", "MANAGER", "SUPERVISOR", "MAINTENANCE", "WORKER"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrator",
  PLANNER: "Planner",
  MANAGER: "Manager",
  SUPERVISOR: "Shift Supervisor",
  MAINTENANCE: "Maintenance Engineer",
  WORKER: "Worker",
};

export const SCHEDULE_STATUSES = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "SUPERSEDED"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];
export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  DRAFT: "Draft",
  PENDING: "Pending Approval",
  APPROVED: "Approved (Active)",
  REJECTED: "Rejected",
  SUPERSEDED: "Superseded",
};

export const WORK_ORDER_STATUSES = ["PENDING", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "DELAYED"] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  PENDING: "Unscheduled",
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In Progress",
  COMPLETED: "Completed",
  DELAYED: "Delayed",
};

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };

export const WORK_ORDER_TYPE_LABELS: Record<string, string> = { PRODUCTION: "Production", MAINTENANCE: "Maintenance", BREAKDOWN: "Breakdown" };

export const MACHINE_CATEGORIES = ["CNC", "LATHE", "PRESS", "WELDING", "GRINDING"] as const;
export type MachineCategory = (typeof MACHINE_CATEGORIES)[number];

/** BR-04: Planlama ufku (gün). Atamalar çizelge başlangıcından itibaren bu süre içinde kalmalıdır. */
export const PLANNING_HORIZON_DAYS = 31;

/** Hangi sayfaya hangi roller erişebilir (middleware ve menü bunu kullanır). */
export const ROUTE_ACCESS: { prefix: string; roles: Role[] }[] = [
  { prefix: "/users", roles: ["ADMIN"] },
  { prefix: "/approvals", roles: ["PLANNER", "MANAGER", "ADMIN"] },
  { prefix: "/schedules", roles: ["PLANNER", "MANAGER", "SUPERVISOR", "WORKER", "ADMIN"] },
  { prefix: "/parts", roles: ["PLANNER", "MANAGER", "SUPERVISOR", "ADMIN"] },
  { prefix: "/capacity", roles: ["PLANNER", "MANAGER", "ADMIN"] },
  { prefix: "/staff", roles: ["PLANNER", "MANAGER", "SUPERVISOR", "ADMIN"] },
  { prefix: "/work-orders", roles: ["PLANNER", "ADMIN"] },
  { prefix: "/machines", roles: ["PLANNER", "MAINTENANCE", "MANAGER", "ADMIN"] },
  { prefix: "/reports", roles: ["PLANNER", "MANAGER", "ADMIN"] },
];

export function canAccessPath(role: string | undefined, pathname: string): boolean {
  // İş emri detay sayfası (adımlar) tüm oturum açmış rollere açıktır; yetki API tarafında kontrol edilir.
  if (/^\/work-orders\/[^/]+$/.test(pathname)) return !!role;
  const rule = ROUTE_ACCESS.find((r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
  if (!rule) return true;
  return !!role && rule.roles.includes(role as Role);
}

/** Planlamacının atama ekleyip değiştirebildiği çizelge durumları. */
export function isEditableSchedule(status: string) {
  return status === "DRAFT" || status === "REJECTED";
}

/** Bu roller yalnızca onaylı (aktif) çizelgeleri görür; taslak ve onay bekleyenler gizlidir. */
export function seesApprovedOnly(role: string) {
  return role === "SUPERVISOR" || role === "WORKER" || role === "MAINTENANCE";
}

/** Bakım dönemi kaydedebilen roller (FR-05). */
export const MAINTENANCE_ROLES: Role[] = ["MAINTENANCE", "PLANNER", "ADMIN"];
/** İş emri ilerleme durumunu güncelleyebilen roller (FR-08); API ve arayüz aynı listeyi kullanır. */
export const PROGRESS_ROLES: Role[] = ["SUPERVISOR", "PLANNER", "ADMIN"];

/** Atölye mevkileri: usta tüm makinelere bakar ve ayar yapar; operatör kendi makinesinde üretim girer; çırak yalnızca görür. */
export const POSITIONS = ["USTA", "OPERATOR", "CIRAK"] as const;
export type Position = (typeof POSITIONS)[number];
export const POSITION_LABELS: Record<Position, string> = { USTA: "Setter (master)", OPERATOR: "Operator", CIRAK: "Apprentice" };
export const POSITION_RANK: Record<string, number> = { USTA: 3, OPERATOR: 2, CIRAK: 1 };

export const COMPLEXITIES = ["SIMPLE", "MEDIUM", "COMPLEX"] as const;
export type Complexity = (typeof COMPLEXITIES)[number];
export const COMPLEXITY_LABELS: Record<Complexity, string> = { SIMPLE: "Simple", MEDIUM: "Medium", COMPLEX: "Complex" };

/** Üretim adedi/fire girebilir mi? Şef, planlamacı, admin ve ustalar her işe; operatör yalnızca kendi makinesindeki işe. */
export function canReportProduction(user: { role: string; position?: string | null }, isOwnAssignment: boolean) {
  if (PROGRESS_ROLES.includes(user.role as Role)) return true;
  if (user.role !== "WORKER") return false;
  if (user.position === "USTA") return true;
  return user.position === "OPERATOR" && isOwnAssignment;
}

/** Roles that may add, deactivate and reactivate workshop staff (UC-10). */
export const STAFF_MANAGER_ROLES: Role[] = ["PLANNER", "MANAGER", "ADMIN"];

/** Who may tick the steps of a maintenance/breakdown task: the assigned worker, or a supervisor, planner or admin. */
export function canUpdateTaskSteps(user: { id: string; role: string }, assignedWorkerId: string | null) {
  return (assignedWorkerId !== null && user.id === assignedWorkerId) || PROGRESS_ROLES.includes(user.role as Role);
}

/** Workers see only work orders given to them (as technician or as operator on a schedule); other roles see all. */
export function canViewWorkOrder(user: { id: string; role: string }, assignedWorkerId: string | null, isOnAssignment: boolean) {
  if (user.role !== "WORKER") return true;
  return (assignedWorkerId !== null && user.id === assignedWorkerId) || isOnAssignment;
}

/** İzin kaydı girebilen roller. */
export const ABSENCE_ROLES: Role[] = ["PLANNER", "SUPERVISOR", "ADMIN"];
