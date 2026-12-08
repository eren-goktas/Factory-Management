import { redirect } from "next/navigation";
import { auth } from "@/auth";
import Sidebar from "@/components/Sidebar";
import type { Role } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  return (
    <div className="flex min-h-screen">
      <Sidebar name={session.user.name ?? ""} role={session.user.role as Role} />
      <main className="flex-1 overflow-x-auto p-6">{children}</main>
    </div>
  );
}
