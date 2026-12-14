"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { ROLE_LABELS, canAccessPath, type Role } from "@/lib/roles-and-statuses";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/approvals", label: "Approval Queues" },
  { href: "/schedules", label: "Schedules" },
  { href: "/work-orders", label: "Work Orders" },
  { href: "/parts", label: "Parts & Routings" },
  { href: "/capacity", label: "Capacity & Order Check" },
  { href: "/staff", label: "Staff & Leave" },
  { href: "/machines", label: "Machines & Maintenance" },
  { href: "/reports", label: "Reports" },
  { href: "/users", label: "Users" },
];

export default function Sidebar({ name, role }: { name: string; role: Role }) {
  const path = usePathname();
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r bg-white p-4">
      <div className="mb-6">
        <div className="text-lg font-bold">Factory Management</div>
        <div className="text-sm text-slate-600">{name}</div>
        <div className="text-xs text-slate-400">{ROLE_LABELS[role] ?? role}</div>
      </div>
      <nav className="flex-1 space-y-1">
        {ITEMS.filter((i) => canAccessPath(role, i.href)).map((i) => (
          <Link key={i.href} href={i.href} className={`block rounded px-3 py-2 text-sm ${path.startsWith(i.href) ? "bg-blue-50 font-medium text-blue-700" : "hover:bg-slate-100"}`}>{i.label}</Link>
        ))}
      </nav>
      <button onClick={() => signOut({ callbackUrl: "/login" })} className="rounded border px-3 py-2 text-sm hover:bg-slate-100">Sign Out</button>
    </aside>
  );
}
