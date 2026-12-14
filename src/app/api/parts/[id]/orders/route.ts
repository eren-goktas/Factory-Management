import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { createOrder, orderInput } from "@/lib/parts";
import { audit } from "@/lib/audit";

/** Parçadan sipariş açar: rotadaki her operasyon için sıralı iş emri oluşturur. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const r = await requireUser(["PLANNER", "ADMIN"]); if (r.response) return r.response;
  const parsed = orderInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const result = await prisma.$transaction((tx) => createOrder(tx, params.id, parsed.data));
  if ("error" in result) return jsonError(result.error!, result.status);
  await audit(r.user.id, "ORDER_CREATE", "Part", params.id, { orderNo: result.orderNo, workOrders: result.workOrders.map((w) => w.code) });
  return NextResponse.json(result, { status: 201 });
}
