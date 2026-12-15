import type { NextAuthConfig } from "next-auth";
import { NextResponse } from "next/server";
import { canAccessPath } from "@/lib/roles-and-statuses";

/**
 * Marks the sign-in as belonging to this browser session. It has no expiry date, so the browser deletes it
 * when it closes: the next time the app opens it asks for a login again instead of reusing the last account.
 */
export const BROWSER_SESSION_COOKIE = "fm-browser-session";

/** Edge uyumlu yapılandırma (middleware'de kullanılır; Prisma/bcrypt içermez). */
export const authConfig = {
  pages: { signIn: "/login" },
  // A sign-in lasts at most one long shift, even if the browser restores its cookies
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 },
  trustHost: true,
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
        token.position = (user as { position?: string }).position ?? "";
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as string;
        session.user.position = (token.position as string) ?? "";
      }
      return session;
    },
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      // A sign-in from an earlier browser session (browser closed since) no longer counts
      const isLoggedIn = !!auth?.user && request.cookies.has(BROWSER_SESSION_COOKIE);
      const isApi = pathname.startsWith("/api/");

      if (pathname.startsWith("/api/auth")) return true;
      if (pathname === "/login") {
        return isLoggedIn ? NextResponse.redirect(new URL("/", request.nextUrl)) : true;
      }
      if (!isLoggedIn) {
        if (isApi) return NextResponse.json({ error: "You need to sign in" }, { status: 401 });
        return false; // /login sayfasına yönlendirilir
      }
      // API rol kontrolleri route handler'larda yapılır
      if (!isApi && !canAccessPath(auth.user.role, pathname)) {
        return NextResponse.redirect(new URL("/?yetkisiz=1", request.nextUrl));
      }
      return true;
    },
  },
} satisfies NextAuthConfig;
