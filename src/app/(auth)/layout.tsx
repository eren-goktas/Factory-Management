import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/database";
import Sidebar from "@/components/Sidebar";
import InactiveStaffAlert from "@/components/InactiveStaffAlert";
import type { Role } from "@/lib/roles-and-statuses";

export const dynamic = "force-dynamic";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  // Token geçerli ama kullanıcı silinmişse oturumu kapattır; rol her zaman veritabanından okunur
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true, role: true } });
  if (!user) redirect("/api/auth/signout");
  return (
    <div className="flex min-h-screen">
      <Sidebar name={user.name} role={user.role as Role} />
      <main className="flex-1 overflow-x-auto p-6">
        {["PLANNER", "MANAGER", "ADMIN"].includes(user.role) && <InactiveStaffAlert canEdit={user.role !== "MANAGER"} />}
        {children}
      </main>
    </div>
  );
}
