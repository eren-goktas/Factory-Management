import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/database";
import { authConfig } from "@/auth.config";

const credentialsSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: { label: "Email" }, password: { label: "Password", type: "password" } },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
        if (!user || !user.isActive || !(await bcrypt.compare(parsed.data.password, user.password))) return null;
        await prisma.auditLog.create({
          data: { userId: user.id, action: "LOGIN", entityType: "User", entityId: user.id },
        });
        return { id: user.id, name: user.name, email: user.email, role: user.role, position: user.position };
      },
    }),
  ],
});
