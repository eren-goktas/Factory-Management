import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { PRIORITIES } from "@/lib/roles-and-statuses";
import { checkOrder } from "@/lib/feasibility";
import { audit } from "@/lib/audit";

const input = z.object({
  partId: z.string().min(1, "Select a part"),
  quantity: z.coerce.number().int("Quantity must be a whole number").min(1, "Quantity must be at least 1").max(1_000_000),
  dueDate: z.coerce.date("Enter a valid due date"),
  priority: z.enum(PRIORITIES).default("MEDIUM"),
});

/** UC-09: siparişi kaydetmeden "yapılır mı?" değerlendirmesi. Veritabanına yazmaz (yalnızca denetim kaydı). */
export async function POST(req: Request) {
  const r = await requireUser(["PLANNER", "MANAGER", "ADMIN"]); if (r.response) return r.response;
  const parsed = input.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const result = await checkOrder(parsed.data);
  if ("error" in result) return jsonError(result.error, result.status);
  await audit(r.user.id, "FEASIBILITY_CHECK", "Part", parsed.data.partId, { quantity: parsed.data.quantity, verdict: result.verdict });
  return NextResponse.json(result);
}
