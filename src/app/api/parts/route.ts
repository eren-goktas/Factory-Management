import { NextResponse } from "next/server";
import { prisma } from "@/lib/database";
import { requireUser, jsonError, zodError } from "@/lib/api-guard";
import { partInput, partOperationsData } from "@/lib/parts";
import { audit } from "@/lib/audit";

/** Parça kartları: rota, stok, açık sipariş sayısı. */
export async function GET() {
  const r = await requireUser(["PLANNER", "MANAGER", "SUPERVISOR", "ADMIN"]); if (r.response) return r.response;
  const parts = await prisma.part.findMany({
    orderBy: { code: "asc" },
    include: {
      operations: { orderBy: { seq: "asc" } },
      stock: true,
      workOrders: { where: { status: { not: "COMPLETED" } }, select: { id: true, code: true, orderNo: true, quantity: true, producedQty: true, scrapQty: true, status: true, dueDate: true, operationSeq: true } },
    },
  });
  return NextResponse.json(parts);
}

/** Yeni parça kartı ve rotası. Kod benzersizdir. */
export async function POST(req: Request) {
  const r = await requireUser(["PLANNER", "ADMIN"]); if (r.response) return r.response;
  const parsed = partInput.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return zodError(parsed.error);
  const { operations, ...data } = parsed.data;
  if (await prisma.part.findUnique({ where: { code: data.code } })) return jsonError("A part with this code already exists", 409);
  const part = await prisma.part.create({ data: { ...data, operations: { create: partOperationsData(operations) } }, include: { operations: true } });
  await audit(r.user.id, "PART_CREATE", "Part", part.id, { code: part.code, operations: operations.length });
  return NextResponse.json(part, { status: 201 });
}
