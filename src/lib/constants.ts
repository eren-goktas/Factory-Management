export const ROLES = ["ADMIN", "PLANNER", "MANAGER", "SUPERVISOR", "WORKER"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Yönetici (Admin)",
  PLANNER: "Planlamacı",
  MANAGER: "Müdür",
  SUPERVISOR: "Vardiya Şefi",
  WORKER: "Çalışan",
};

export const SCHEDULE_STATUSES = ["DRAFT", "PENDING", "APPROVED", "REJECTED"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];
export const SCHEDULE_STATUS_LABELS: Record<ScheduleStatus, string> = {
  DRAFT: "Taslak",
  PENDING: "Onay Bekliyor",
  APPROVED: "Onaylandı",
  REJECTED: "Reddedildi",
};

export const WORK_ORDER_STATUSES = ["PENDING", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "DELAYED"] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  PENDING: "Planlanmadı",
  SCHEDULED: "Planlandı",
  IN_PROGRESS: "Başladı",
  COMPLETED: "Tamamlandı",
  DELAYED: "Gecikti",
};

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = { LOW: "Düşük", MEDIUM: "Orta", HIGH: "Yüksek", URGENT: "Acil" };

/** Hangi sayfaya hangi roller erişebilir (middleware ve menü bunu kullanır). */
export const ROUTE_ACCESS: { prefix: string; roles: Role[] }[] = [
  { prefix: "/users", roles: ["ADMIN"] },
  { prefix: "/approvals", roles: ["PLANNER", "MANAGER", "ADMIN"] },
  { prefix: "/schedules", roles: ["PLANNER", "MANAGER", "ADMIN"] },
  { prefix: "/work-orders", roles: ["PLANNER", "ADMIN"] },
  { prefix: "/machines", roles: ["PLANNER", "ADMIN"] },
  { prefix: "/supervisor", roles: ["SUPERVISOR", "MANAGER", "ADMIN"] },
  { prefix: "/my-assignments", roles: ["WORKER", "SUPERVISOR", "ADMIN"] },
];

export function canAccessPath(role: string | undefined, pathname: string): boolean {
  // İş emri detay sayfası (adımlar) tüm oturum açmış rollere açıktır; yetki API tarafında kontrol edilir.
  if (/^\/work-orders\/[^/]+$/.test(pathname)) return !!role;
  const rule = ROUTE_ACCESS.find((r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
  if (!rule) return true;
  return !!role && rule.roles.includes(role as Role);
}

export const EDITABLE_SCHEDULE_STATUSES: ScheduleStatus[] = ["DRAFT", "REJECTED"];
