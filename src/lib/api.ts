import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { auth } from "@/auth";
import type { Role } from "@/lib/constants";

export interface SessionUser {
  id: string;
  role: Role;
  name?: string | null;
  email?: string | null;
}

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function zodError(err: ZodError) {
  return jsonError("Geçersiz veri", 400, { issues: err.flatten() });
}

/**
 * Oturumu ve (isteğe bağlı) rolü doğrular.
 * Başarısızsa { response } döner; route handler bunu doğrudan geri döndürmelidir.
 */
export async function requireUser(roles?: Role[]): Promise<{ user: SessionUser; response?: never } | { user?: never; response: NextResponse }> {
  const session = await auth();
  if (!session?.user?.id) return { response: jsonError("Oturum açmanız gerekiyor", 401) };
  const user = session.user as SessionUser;
  if (roles && !roles.includes(user.role)) {
    return { response: jsonError("Bu işlem için yetkiniz yok", 403) };
  }
  return { user };
}
