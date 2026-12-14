import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/database";
import type { Role } from "@/lib/roles-and-statuses";

export interface SessionUser {
  id: string;
  role: Role;
  position?: string | null;
  name?: string | null;
  email?: string | null;
}

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function zodError(err: ZodError) {
  // İlk hatanın mesajı doğrudan gösterilir; ayrıntılar `issues` içinde kalır
  return jsonError(err.issues[0]?.message ?? "Invalid data", 400, { issues: err.flatten() });
}

/**
 * Oturumu ve (isteğe bağlı) rolü doğrular.
 * Rol JWT'den değil veritabanından okunur: silinen kullanıcı veya değiştirilen rol, token süresi dolmadan geçerli olur (NFR-04).
 * Başarısızsa { response } döner; route handler bunu doğrudan geri döndürmelidir.
 */
export async function requireUser(roles?: Role[]): Promise<{ user: SessionUser; response?: never } | { user?: never; response: NextResponse }> {
  const session = await auth();
  if (!session?.user?.id) return { response: jsonError("You need to sign in", 401) };
  const current = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, position: true, name: true, email: true, isActive: true } });
  // Pasif yapılan çalışanın eski oturumu da geçersizdir (UC-10)
  if (!current || !current.isActive) return { response: jsonError("Session is invalid; please sign in again", 401) };
  const { isActive: _active, ...rest } = current;
  const user: SessionUser = { ...rest, role: current.role as Role };
  if (roles && !roles.includes(user.role)) {
    return { response: jsonError("You are not allowed to do this", 403) };
  }
  return { user };
}
