import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireUser, zodError } from "@/lib/api";
import { runAiAssign } from "@/lib/ai-assign";

const schema = z.object({ workOrderId: z.string().min(1) });

export async function POST(req: Request) {
  const { user, response } = await requireUser(["PLANNER", "MANAGER", "ADMIN", "SUPERVISOR"]);
  if (response) return response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  try {
    return NextResponse.json(await runAiAssign(parsed.data.workOrderId, user.id));
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "AI atama başarısız", 404);
  }
}
